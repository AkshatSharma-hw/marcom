/**
 * X7 Integrations and data connectors: each FR's acceptance check, proved on every
 * pack, then again through the mounted page where the check is a block.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DemoControls } from '@/components/admin/DemoControls';
import { ConnectorAlertWatcher } from '@/components/marcomm/ConnectorAlertWatcher';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DATA_COLLECTIONS,
  connectorAlertId,
  connectorAlertsDue,
  getCustomerDataSeed,
  type Connector,
} from '@/data/enterprise/customerData';
import {
  DATA_ENGINEER_ROLE,
  INTEGRATION_COLLECTIONS,
  INTEGRATION_ENGINEER_ROLE,
  RUN_LOG_LENGTH,
  SECURITY_REVIEW_ROLE,
  approveChange,
  canConfigure,
  canOperate,
  canRaiseChange,
  canReviewSecurity,
  canWithdraw,
  changeLog,
  connectorAlertView,
  connectorFocus,
  connectorInScope,
  consecutiveFailures,
  coverageBlockers,
  coverageLabel,
  decisionBlockers,
  enableBlockers,
  failedRunsSinceSuccess,
  getIntegrationsSeed,
  integrationTiles,
  lastErrorOf,
  loadRows,
  mappingDiff,
  mappingIssues,
  naturalKeysOf,
  needsRecovery,
  openChangeOf,
  operateBlockers,
  ownerBlockers,
  ownerCandidates,
  previewReplay,
  raiseChange,
  rejectChange,
  replayBounds,
  retryBlockers,
  runReplay,
  runRetry,
  runTrend,
  runsOf,
  simulateFailedRun,
  stakeholderForRole,
  statusFromFailures,
  targetIntegrity,
  thresholdReadings,
  typeMismatches,
  typesCompatible,
  validateChangeDraft,
  validateRejection,
  validateReplay,
  type ChangeRequest,
  type ConnectorMapping,
  type ConnectorRun,
  type IntegrationsSeed,
  type TargetTable,
} from '@/data/enterprise/integrations';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { fmtStamp } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import IntegrationsPage from '@/pages/IntegrationsPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* jsdom has no layout, so ResponsiveContainer would measure zero. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const name = (id: string): string => `Person ${id}`;
const mappingFor = (seed: IntegrationsSeed, id: string) => seed.mappings.find((m) => m.connectorId === id) as ConnectorMapping;
const tableFor = (seed: IntegrationsSeed, id: string) => seed.targets.find((t) => t.connectorId === id) as TargetTable;
const thresholdFor = (seed: IntegrationsSeed, id: string) => {
  const found = seed.thresholds.find((t) => t.connectorId === id);
  if (!found) throw new Error(`No threshold for ${id}`);
  return found;
};

describe.each(PACKS)('X7 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const { connectors } = getCustomerDataSeed(pack);
  const seed = getIntegrationsSeed(pack);
  const adminId = stakeholderForRole('Platform Admin', db.stakeholders);
  const managerId = stakeholderForRole('Campaign Manager', db.stakeholders);
  const failed = connectors.find((c) => c.status === 'Failed') as Connector;
  const delayed = connectors.find((c) => c.status === 'Delayed') as Connector;
  const unowned = connectors.find((c) => c.ownerStakeholderId === '') as Connector;

  it('gives every connector a mapping, a threshold, a run log and a target', () => {
    for (const connector of connectors) {
      expect(mappingFor(seed, connector.id), connector.id).toBeDefined();
      expect(thresholdFor(seed, connector.id)).toBeDefined();
      expect(tableFor(seed, connector.id)).toBeDefined();
      expect(runsOf(connector.id, seed.runs).filter((r) => r.kind === 'Scheduled')).toHaveLength(RUN_LOG_LENGTH);
    }
    expect(new Set(seed.runs.map((r) => r.id)).size).toBe(seed.runs.length);
  });

  it('keeps each run log in step with its connector', () => {
    for (const connector of connectors) {
      const runs = runsOf(connector.id, seed.runs).filter((r) => r.kind === 'Scheduled');
      expect(runs[0].startedAt, connector.id).toBe(connector.lastRunAt);
      expect(runs.find((r) => r.outcome === 'Succeeded')?.startedAt, connector.id).toBe(connector.lastSuccessAt);
      expect(statusFromFailures(consecutiveFailures(runs), thresholdFor(seed, connector.id)), connector.id).toBe(connector.status);
    }
  });

  it('is the same on every call, with no clock or randomness behind it', () => {
    expect(getIntegrationsSeed(pack)).toBe(seed);
    expect(seed.runs.every((r) => r.startedAt < DEMO_NOW_ISO)).toBe(true);
  });

  it('FR-X7.01: the seeded unowned connector is off and blocked until it has an owner', () => {
    expect(unowned.enabled).toBe(false);
    expect(enableBlockers(unowned)).toEqual(['Assign an owner before enabling this connector.']);
    expect(enableBlockers({ ownerStakeholderId: managerId })).toEqual([]);
    for (const connector of connectors.filter((c) => c.ownerStakeholderId !== '')) {
      expect(enableBlockers(connector), connector.id).toEqual([]);
    }
  });

  it('FR-X7.01: offers only people who can sign in and open the page as owners', () => {
    const ids = ownerCandidates(db.stakeholders).map((s) => s.id);
    expect(ids).toContain(adminId);
    expect(ids).toContain(managerId);
    expect(new Set(ownerCandidates(db.stakeholders).map((s) => s.role)).size).toBe(ids.length);
    for (const connector of connectors.filter((c) => c.ownerStakeholderId !== '')) {
      expect(ids, connector.id).toContain(connector.ownerStakeholderId);
    }
  });

  it('FR-X7.02: seeds one type mismatch, on the delayed feed, and every other mapping is clean', () => {
    const mismatched = seed.mappings.filter((m) => typeMismatches(m.rows, m).length > 0);
    expect(mismatched.map((m) => m.connectorId)).toEqual([delayed.id]);
    for (const mapping of seed.mappings.filter((m) => m.connectorId !== delayed.id)) {
      expect(mappingIssues(mapping.rows, mapping), mapping.id).toEqual([]);
    }
  });

  it('FR-X7.03: failed is above its threshold and delayed is below it', () => {
    const count = (c: Connector) => consecutiveFailures(runsOf(c.id, seed.runs));
    expect(count(failed)).toBeGreaterThan(thresholdFor(seed, failed.id).maxConsecutiveFailures);
    expect(count(delayed)).toBeGreaterThan(0);
    expect(count(delayed)).toBeLessThanOrEqual(thresholdFor(seed, delayed.id).maxConsecutiveFailures);
    expect(connectorAlertsDue([delayed], [])).toEqual([]);
  });

  it('FR-X7.03: tracks all three measures, with a latency and a row count breach to see', () => {
    const breached = (metric: string) =>
      connectors.filter((c) =>
        thresholdReadings(runsOf(c.id, seed.runs), thresholdFor(seed, c.id)).some((r) => r.metric === metric && r.breached),
      );
    expect(breached('Consecutive failures').map((c) => c.id)).toEqual([failed.id]);
    expect(breached('Latency').length).toBe(1);
    expect(breached('Rows per run').length).toBe(1);
    expect(breached('Latency')[0].status).toBe('Healthy');
  });

  it('FR-X7.03: a repeat failure of the seeded failure adds no second alert', () => {
    const first = connectorAlertsDue(connectors, []);
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe(connectorAlertId(failed));
    expect(first[0].recipientStakeholderId).toBe(failed.ownerStakeholderId);

    const { run, connectorPatch } = simulateFailedRun({
      connector: failed, runs: seed.runs, threshold: thresholdFor(seed, failed.id), actorId: adminId,
    });
    const after = connectors.map((c) => (c.id === failed.id ? { ...c, ...connectorPatch } : c));
    expect(after.find((c) => c.id === failed.id)?.status).toBe('Failed');
    expect(connectorAlertsDue(after, first)).toEqual([]);
    expect(consecutiveFailures(runsOf(failed.id, [run, ...seed.runs]))).toBe(consecutiveFailures(runsOf(failed.id, seed.runs)) + 1);
  });

  it('FR-X7.04: holds every target row under a unique natural key, with a partial load to skip', () => {
    for (const table of seed.targets) expect(targetIntegrity(table.rows).duplicates, table.id).toBe(0);
    const partial = failedRunsSinceSuccess(runsOf(failed.id, seed.runs)).filter((r) => r.rowsWritten > 0);
    expect(partial).toHaveLength(1);
  });

  it('FR-X7.04: a retry moves the failed connector to Healthy and skips what already landed', () => {
    const mapping = mappingFor(seed, failed.id);
    const table = tableFor(seed, failed.id);
    const result = runRetry({ connector: failed, runs: seed.runs, mapping, table, actorId: managerId });
    expect(result.connectorPatch).toMatchObject({ status: 'Healthy', lastSuccessAt: DEMO_NOW_ISO, lastRunAt: DEMO_NOW_ISO });
    expect(result.connectorPatch.lastError).toBeUndefined();
    expect(result.run.outcome).toBe('Succeeded');
    expect(result.run.rowsSkipped).toBe(2);
    expect(result.run.rowsWritten).toBe(result.run.rowsRead - 2);
    expect(result.connectorPatch.rowCount).toBe(failed.rowCount + result.run.rowsWritten);
    expect(targetIntegrity(result.rows).duplicates).toBe(0);
  });

  it('FR-X7.04: replaying the same range twice creates no duplicate in the target', () => {
    for (const connector of connectors) {
      const mapping = mappingFor(seed, connector.id);
      const table = tableFor(seed, connector.id);
      const draft = replayBounds(runsOf(connector.id, seed.runs));
      expect(draft, connector.id).not.toBeNull();
      if (!draft) continue;

      const first = runReplay({ connector, runs: seed.runs, mapping, table, actorId: adminId, draft });
      const second = runReplay({
        connector, runs: [first.run, ...seed.runs], mapping, table: { rows: first.rows }, actorId: adminId, draft,
      });
      expect(second.run.rowsWritten, connector.id).toBe(0);
      expect(second.run.rowsSkipped, connector.id).toBe(first.run.rowsRead);
      expect(second.rows, connector.id).toHaveLength(first.rows.length);
      expect(targetIntegrity(second.rows).duplicates, connector.id).toBe(0);
    }
  });

  it('FR-X7.05: a waiting change is not in the live configuration, a deployed one is', () => {
    const live = (change: ChangeRequest) => {
      const connector = connectors.find((c) => c.id === change.connectorId) as Connector;
      return change.proposed.kind === 'Schedule'
        ? change.proposed.schedule === connector.schedule
        : mappingDiff(mappingFor(seed, connector.id).rows, change.proposed.rows).length === 0;
    };
    const by = (status: ChangeRequest['status']) => seed.changes.filter((c) => c.status === status);
    expect(by('Pending approval')).toHaveLength(2);
    expect(by('Pending approval').some(live)).toBe(false);
    expect(by('Rejected').some(live)).toBe(false);
    expect(by('Deployed').length).toBeGreaterThan(0);
    expect(by('Deployed').every(live)).toBe(true);
  });

  it('FR-X7.05: seeds one change only its owner can decide, and one its owner cannot', () => {
    const blockers = (change: ChangeRequest, actorId: string) =>
      decisionBlockers(change, connectors.find((c) => c.id === change.connectorId) as Connector, actorId, name);
    const [routed, selfRaised] = seed.changes.filter((c) => c.status === 'Pending approval');
    expect(routed.raisedBy).toBe(adminId);
    expect(blockers(routed, managerId)).toEqual([]);
    expect(blockers(routed, adminId)[0]).toMatch(/^You raised this/);
    expect(selfRaised.raisedBy).toBe(connectors.find((c) => c.id === selfRaised.connectorId)?.ownerStakeholderId);
    /* INTEG-001: a change the system owner raised goes to the VP of Digital Marketing. */
    expect(blockers(selfRaised, adminId)[0]).toBe('You raised this, so the VP of Digital Marketing decides it.');
    expect(blockers(selfRaised, managerId)[0]).toContain('Routed to the VP of Digital Marketing because');
    const vp = (change: ChangeRequest) =>
      decisionBlockers(change, connectors.find((c) => c.id === change.connectorId) as Connector, 'VP', name, 'VP of Digital Marketing');
    expect(vp(selfRaised)).toEqual([]);
  });

  it('X7 scenario coverage: an empty brand list shows under every brand scope', () => {
    const everyBrand = connectors.filter((c) => c.brandIds.length === 0);
    expect(connectors.filter((c) => c.brandIds.length > 0).map((c) => c.category)).toEqual(['Commerce']);
    for (const brand of db.brands) {
      const visible = connectors.filter((c) => connectorInScope(c, { brandId: brand.id }));
      for (const connector of everyBrand) expect(visible).toContain(connector);
    }
  });
});

describe('X7 rules', () => {
  const db = getPackDB('default');
  const { connectors } = getCustomerDataSeed('default');
  const seed = getIntegrationsSeed('default');
  const adminId = stakeholderForRole('Platform Admin', db.stakeholders);
  const managerId = stakeholderForRole('Campaign Manager', db.stakeholders);
  const legalId = stakeholderForRole(SECURITY_REVIEW_ROLE, db.stakeholders);
  const failed = connectors.find((c) => c.status === 'Failed') as Connector;
  const delayed = connectors.find((c) => c.status === 'Delayed') as Connector;
  const unowned = connectors.find((c) => c.ownerStakeholderId === '') as Connector;
  const managerOwned = connectors.find((c) => c.ownerStakeholderId === managerId && c.status === 'Healthy') as Connector;
  const [routed, selfRaised] = seed.changes.filter((c) => c.status === 'Pending approval');

  describe('roles', () => {
    it('maps the spec roles to app roles', () => {
      expect(INTEGRATION_ENGINEER_ROLE).toBe('Platform Admin');
      expect(DATA_ENGINEER_ROLE).toBe('Platform Admin');
      expect(SECURITY_REVIEW_ROLE).toBe('Legal/Compliance Reviewer');
    });

    it('resolves a role to the same person rbac signs in, and never matches an empty owner', () => {
      expect(stakeholderForRole('CMO', db.stakeholders)).toBe(db.stakeholders.find((s) => s.role === 'CMO')?.id);
      expect(canOperate('CMO', '', unowned)).toBe(false);
    });

    it('lets engineers configure, and owners operate only their own connectors', () => {
      expect(canConfigure('Platform Admin')).toBe(true);
      expect(canConfigure('CMO')).toBe(false);
      expect(canOperate('Campaign Manager', managerId, managerOwned)).toBe(true);
      const adminOwned = connectors.find((c) => c.ownerStakeholderId === adminId) as Connector;
      expect(canOperate('Campaign Manager', managerId, adminOwned)).toBe(false);
      expect(canOperate('Platform Admin', adminId, managerOwned)).toBe(true);
    });

    it('lets a system owner raise a change, so every connector has a second person', () => {
      expect(canRaiseChange('Campaign Manager', managerId, connectors)).toBe(true);
      expect(canRaiseChange('Platform Admin', adminId, connectors)).toBe(true);
      expect(canRaiseChange('CMO', stakeholderForRole('CMO', db.stakeholders), connectors)).toBe(false);
    });
  });

  describe('FR-X7.01 registry', () => {
    it('cannot clear an owner, so an enabled connector stays owned', () => {
      const candidates = ownerCandidates(db.stakeholders);
      expect(ownerBlockers('', candidates)).toEqual(['Choose an owner.']);
      expect(ownerBlockers(managerId, candidates)).toEqual([]);
      expect(ownerBlockers('STK-NOPE', candidates)).toHaveLength(1);
    });

    it('honours the brand scope, and names the coverage', () => {
      const [a, b] = db.brands;
      const narrow = { brandIds: [a.id] };
      expect(connectorInScope(narrow, { brandId: a.id })).toBe(true);
      expect(connectorInScope(narrow, { brandId: b.id })).toBe(false);
      expect(connectorInScope(narrow, {})).toBe(true);
      expect(coverageLabel({ brandIds: [] }, name)).toBe('All brands');
      expect(coverageLabel(narrow, name)).toBe(`Person ${a.id}`);
    });

    it('keeps identity connectors across brands', () => {
      const identity = connectors.find((c) => c.category === 'Identity') as Connector;
      expect(coverageBlockers(identity, [db.brands[0].id])).toHaveLength(1);
      expect(coverageBlockers(identity, [])).toEqual([]);
      expect(coverageBlockers(failed, [db.brands[0].id])).toEqual([]);
    });

    it('tags B2B and B2C connectors as the scenario coverage says', () => {
      const focus = (category: string) => connectorFocus(connectors.find((c) => c.category === category) as Connector);
      expect(focus('CRM')).toBe('B2B');
      expect(focus('Marketing automation')).toBe('B2B');
      expect(focus('Commerce')).toBe('B2C');
      expect(focus('Finance')).toBe('B2B and B2C');
    });

    it('falls back to the failed run when the connector recorded no error', () => {
      expect(delayed.lastError).toBeUndefined();
      expect(lastErrorOf(delayed, runsOf(delayed.id, seed.runs))).toContain('timeout');
      expect(lastErrorOf(failed, runsOf(failed.id, seed.runs))).toBe(failed.lastError);
    });
  });

  describe('FR-X7.02 mapping', () => {
    const mapping = mappingFor(seed, delayed.id);

    it('accepts a match and a safe widening, and nothing else', () => {
      expect(typesCompatible('string', 'string')).toBe(true);
      expect(typesCompatible('integer', 'decimal')).toBe(true);
      expect(typesCompatible('date', 'timestamp')).toBe(true);
      expect(typesCompatible('decimal', 'integer')).toBe(false);
      expect(typesCompatible('timestamp', 'date')).toBe(false);
      expect(typesCompatible('string', 'integer')).toBe(false);
    });

    it('blocks the seeded mismatch from saving, and lets the correction through', () => {
      const draft = { reason: 'Fix the points type', proposed: { kind: 'Mapping' as const, rows: mapping.rows } };
      expect(validateChangeDraft(draft, delayed, mapping, []).mapping).toContain('Type mismatch');

      const corrected = mapping.rows.map((r) => (r.sourceField === 'points_balance' ? { ...r, sourceField: 'points_total' } : r));
      expect(mappingIssues(corrected, mapping)).toEqual([]);
      expect(validateChangeDraft({ ...draft, proposed: { kind: 'Mapping', rows: corrected } }, delayed, mapping, [])).toEqual({});
    });

    it('catches a blank row, a target used twice and an unmapped natural key', () => {
      const [key, second] = mapping.rows;
      const messages = (rows: typeof mapping.rows) => mappingIssues(rows, mapping).map((i) => i.message).join(' ');
      expect(messages([key, { id: 'X', sourceField: '', targetField: '' }])).toContain('Choose a source and a target field.');
      expect(messages([key, { ...second, targetField: key.targetField }])).toContain('mapped more than once');
      expect(messages([second])).toContain('Map the natural key');
    });

    it('needs a real change and a reason', () => {
      const clean = mappingFor(seed, failed.id);
      const errors = validateChangeDraft({ reason: ' ', proposed: { kind: 'Mapping', rows: clean.rows } }, failed, clean, []);
      expect(errors.mapping).toBe('Nothing has changed from the live mapping.');
      expect(errors.reason).toBeDefined();
    });

    it('describes what a change does', () => {
      const [first, second] = mapping.rows;
      const after = [{ ...first, targetField: 'tier_name' }, { id: 'MR-9', sourceField: 'a', targetField: 'b' }];
      expect(mappingDiff([first, second], after).map((d) => d.change).sort()).toEqual(['Added', 'Changed', 'Removed']);
    });
  });

  describe('FR-X7.03 monitoring', () => {
    const healthy = managerOwned;
    const threshold = thresholdFor(seed, healthy.id);

    const failTimes = (times: number) => {
      let runs: ConnectorRun[] = seed.runs;
      let connector = healthy;
      const seen: string[] = [];
      for (let i = 0; i < times; i += 1) {
        const { run, connectorPatch } = simulateFailedRun({ connector, runs, threshold, actorId: adminId });
        runs = [run, ...runs];
        connector = { ...connector, ...connectorPatch };
        seen.push(connector.status);
      }
      return { connector, seen };
    };

    it('stays below Failed, and so below an alert, until the failures pass the threshold', () => {
      const { maxConsecutiveFailures: limit } = threshold;
      const { connector, seen } = failTimes(limit + 1);
      expect(seen.slice(0, limit).every((s) => s === 'Delayed')).toBe(true);
      expect(seen[limit]).toBe('Failed');
      const due = connectorAlertsDue([connector], []);
      expect(due).toHaveLength(1);
      expect(due[0].recipientStakeholderId).toBe(healthy.ownerStakeholderId);
      expect(connectorAlertsDue([failTimes(limit).connector], [])).toEqual([]);
    });

    it('adds no alert however many more failures follow', () => {
      const { maxConsecutiveFailures: limit } = threshold;
      const raised = connectorAlertsDue([failTimes(limit + 1).connector], []);
      expect(connectorAlertsDue([failTimes(limit + 5).connector], raised)).toEqual([]);
    });

    it('ignores a replay when counting failures, because it is not a sync', () => {
      const replay: ConnectorRun = { ...runsOf(failed.id, seed.runs)[0], id: 'RUN-9999', kind: 'Replay', outcome: 'Succeeded', startedAt: DEMO_NOW_ISO };
      expect(consecutiveFailures(runsOf(failed.id, [replay, ...seed.runs]))).toBe(consecutiveFailures(runsOf(failed.id, seed.runs)));
    });

    it('reads the alert the watcher raised, and raises nothing itself', () => {
      const before = connectorAlertView(failed, [], name);
      expect(before).toMatchObject({ state: 'Due', count: 0 });
      const [alert] = connectorAlertsDue([failed], []);
      expect(connectorAlertView(failed, [alert], name)).toMatchObject({ state: 'Sent', count: 1 });
      expect(connectorAlertView(failed, [{ ...alert, read: true }], name).state).toBe('Read');
      expect(connectorAlertView({ ...failed, status: 'Healthy' }, [alert], name).detail).toContain('recovered');
      expect(connectorAlertView({ ...failed, ownerStakeholderId: '' }, [], name).state).toBe('No owner to alert');
      expect(connectorAlertView(healthy, [], name).state).toBe('Not raised');
    });

    it('shows a trend from the newer half of the log against the older half', () => {
      const trend = runTrend(runsOf(failed.id, seed.runs));
      expect(trend.direction).toBe('Failures rising');
      expect(trend.failuresRecent).toBeGreaterThan(trend.failuresEarlier);
      expect(trend.points).toHaveLength(RUN_LOG_LENGTH);
      expect(trend.points[0].at < trend.points[trend.points.length - 1].at).toBe(true);
      expect(runTrend(runsOf(healthy.id, seed.runs)).direction).toBe('Failures steady');
    });

    it('builds governed tiles with one decimal place and a simulated source', () => {
      const tiles = integrationTiles(connectors, seed.runs);
      expect(tiles.map((t) => t.name)).toEqual(['Healthy connectors', 'Failed runs', 'Average latency', 'Rows written']);
      expect(tiles[0].valueText).toMatch(/^\d+\.\d%$/);
      for (const tile of tiles) {
        expect(tile.sourceLabel).toBe('Simulated run log');
        expect(tile.definition.length).toBeGreaterThan(0);
        expect(tile.lastRefreshAt).not.toBeNull();
      }
      expect(tiles[0].status).toBe('Off track');
    });
  });

  describe('FR-X7.04 retry and replay', () => {
    const mapping = mappingFor(seed, failed.id);
    const table = tableFor(seed, failed.id);
    const newest = runsOf(failed.id, seed.runs);

    it('skips a key the target holds and never rewrites its loader', () => {
      const load = loadRows([{ naturalKey: 'A', loadedByRunId: 'RUN-1' }], ['A', 'B', 'B'], 'RUN-2');
      expect(load).toMatchObject({ read: 2, inserted: 1, skipped: 1 });
      expect(load.rows).toEqual([
        { naturalKey: 'A', loadedByRunId: 'RUN-1' },
        { naturalKey: 'B', loadedByRunId: 'RUN-2' },
      ]);
    });

    it('derives the same keys for a window every time', () => {
      const [run] = newest;
      expect(naturalKeysOf(run, 'ORD')).toEqual(naturalKeysOf(run, 'ORD'));
      expect(naturalKeysOf(run, 'ORD')).toHaveLength(run.rowsRead);
      expect(naturalKeysOf({ ...run, kind: 'Retry' }, 'ORD')).toEqual([]);
    });

    it('previews exactly what the replay then does', () => {
      const draft = replayBounds(newest) as { from: string; to: string };
      const preview = previewReplay(newest, mapping, table, draft);
      const { run } = runReplay({ connector: failed, runs: seed.runs, mapping, table, actorId: adminId, draft });
      expect({ read: run.rowsRead, inserted: run.rowsWritten, skipped: run.rowsSkipped }).toEqual(preview);
    });

    it('leaves status alone on a replay, which does not show the feed works again', () => {
      const draft = replayBounds(newest) as { from: string; to: string };
      const { connectorPatch } = runReplay({ connector: failed, runs: seed.runs, mapping, table, actorId: adminId, draft });
      expect(Object.keys(connectorPatch)).toEqual(['rowCount']);
    });

    it('a retry after a replay of the same windows writes nothing new', () => {
      const draft = replayBounds(newest) as { from: string; to: string };
      const replay = runReplay({ connector: failed, runs: seed.runs, mapping, table, actorId: adminId, draft });
      const retry = runRetry({ connector: failed, runs: [replay.run, ...seed.runs], mapping, table: { rows: replay.rows }, actorId: adminId });
      expect(retry.run.rowsWritten).toBe(0);
      expect(retry.run.rowsSkipped).toBe(retry.run.rowsRead);
      expect(retry.connectorPatch.status).toBe('Healthy');
    });

    it('validates a replay range, and refuses one with no runs', () => {
      expect(validateReplay({ from: '', to: '' }, newest)).toMatchObject({ from: expect.any(String), to: expect.any(String) });
      expect(validateReplay({ from: TODAY, to: '2026-01-01' }, newest).to).toContain('before the start date');
      expect(validateReplay({ from: TODAY, to: '2027-01-01' }, newest).to).toContain('future');
      expect(validateReplay({ from: '2026-01-01', to: '2026-01-02' }, newest).from).toContain('No runs in this range');
      expect(validateReplay(replayBounds(newest) as { from: string; to: string }, newest)).toEqual({});
    });

    it('blocks a retry for a role that cannot run the connector, or with nothing to retry', () => {
      expect(retryBlockers('CMO', stakeholderForRole('CMO', db.stakeholders), failed, newest)[0]).toContain('Only the connector owner');
      expect(retryBlockers('Campaign Manager', managerId, failed, newest)).toEqual([]);
      expect(retryBlockers('Platform Admin', adminId, { ...failed, enabled: false }, newest)).toContain('Enable the connector first.');
      const healthy = runsOf(managerOwned.id, seed.runs);
      expect(retryBlockers('Platform Admin', adminId, managerOwned, healthy)).toContain('The latest run did not fail, so there is nothing to retry.');
      expect(needsRecovery(managerOwned, healthy)).toBe(false);
      expect(needsRecovery(delayed, runsOf(delayed.id, seed.runs))).toBe(true);
      expect(operateBlockers('Legal/Compliance Reviewer', legalId, failed)).toHaveLength(1);
    });
  });

  describe('FR-X7.05 change control', () => {
    const live = mappingFor(seed, managerOwned.id);
    const scheduleDraft = (schedule: string, reason = 'Because') => ({ reason, proposed: { kind: 'Schedule' as const, schedule } });

    it('raises a request and leaves the connector and mapping untouched', () => {
      const change = raiseChange(scheduleDraft('Weekly'), managerOwned, live, seed.changes, adminId);
      expect(change).toMatchObject({ status: 'Pending approval', raisedBy: adminId, id: 'CHG-005' });
      expect(change.before).toEqual({ kind: 'Schedule', schedule: managerOwned.schedule });
      expect(change.history.map((e) => e.action)).toEqual(['Raised']);
      expect(managerOwned.schedule).not.toBe('Weekly');
    });

    it('needs a new schedule, a reason, an owner, and no other open change', () => {
      expect(validateChangeDraft(scheduleDraft(managerOwned.schedule), managerOwned, live, []).schedule).toContain('already the live');
      expect(validateChangeDraft(scheduleDraft('Weekly', ''), managerOwned, live, []).reason).toBeDefined();
      expect(validateChangeDraft(scheduleDraft('Weekly'), unowned, mappingFor(seed, unowned.id), []).connector).toContain('Assign an owner');
      const waiting = connectors.find((c) => c.id === selfRaised.connectorId) as Connector;
      expect(validateChangeDraft(scheduleDraft('Weekly'), waiting, mappingFor(seed, waiting.id), seed.changes).connector).toContain(selfRaised.id);
      expect(openChangeOf(waiting.id, 'Schedule', seed.changes)?.id).toBe(selfRaised.id);
    });

    it('lets only the system owner decide, and never their own change', () => {
      const change = { status: 'Pending approval' as const, raisedBy: adminId };
      expect(decisionBlockers(change, managerOwned, managerId, name)).toEqual([]);
      expect(decisionBlockers(change, managerOwned, legalId, name)[0]).toBe(`Only the system owner, Person ${managerId}, can decide this.`);
      expect(decisionBlockers({ ...change, raisedBy: managerId }, managerOwned, managerId, name)[0]).toMatch(/^You raised this/);
      expect(decisionBlockers(change, unowned, '', name)[0]).toContain('no owner');
      expect(decisionBlockers({ ...change, status: 'Deployed' }, managerOwned, managerId, name)[0]).toContain('closed');
    });

    it('follows the owner: reassigning routes a stuck change to the new owner', () => {
      const connector = connectors.find((c) => c.id === selfRaised.connectorId) as Connector;
      expect(decisionBlockers(selfRaised, connector, adminId, name)).toHaveLength(1);
      expect(decisionBlockers(selfRaised, { ...connector, ownerStakeholderId: managerId }, managerId, name)).toEqual([]);
      expect(decisionBlockers(selfRaised, { ...connector, ownerStakeholderId: adminId }, adminId, name)[0]).toBe('You raised this, so the VP of Digital Marketing decides it.');
    });

    it('deploys on approval and logs it', () => {
      const schedule = approveChange(selfRaised, mappingFor(seed, selfRaised.connectorId), managerId, '');
      expect(schedule.connector).toEqual({ schedule: 'Every 6 hours' });
      expect(schedule.mapping).toBeUndefined();
      expect(schedule.change.history?.map((e) => e.action)).toEqual(['Raised', 'Approved', 'Deployed']);

      const mapping = mappingFor(seed, routed.connectorId);
      const deployed = approveChange(routed, mapping, managerId, 'Fine');
      expect(deployed.mapping?.version).toBe(mapping.version + 1);
      expect(deployed.mapping?.rows).toEqual(routed.proposed.kind === 'Mapping' ? routed.proposed.rows : []);
      expect(deployed.connector).toBeUndefined();
    });

    it('rejects with a reason and deploys nothing', () => {
      expect(validateRejection(' ').note).toBeDefined();
      expect(validateRejection('No')).toEqual({});
      const patch = rejectChange(routed, managerId, 'No').change;
      expect(patch.status).toBe('Rejected');
      expect(patch.history?.[patch.history.length - 1]).toMatchObject({ action: 'Rejected', note: 'No' });
    });

    it('lets only the raiser withdraw, and only while it waits', () => {
      expect(canWithdraw(routed, adminId)).toBe(true);
      expect(canWithdraw(routed, managerId)).toBe(false);
      expect(canWithdraw({ ...routed, status: 'Deployed' }, adminId)).toBe(false);
    });

    it('lets security review mark a change once, and only that role', () => {
      expect(canReviewSecurity(SECURITY_REVIEW_ROLE, routed)).toBe(true);
      expect(canReviewSecurity('Platform Admin', routed)).toBe(false);
      expect(canReviewSecurity(SECURITY_REVIEW_ROLE, { securityReviewedBy: legalId })).toBe(false);
    });

    it('logs every step newest first', () => {
      const log = changeLog(seed.changes);
      expect(log).toHaveLength(seed.changes.flatMap((c) => c.history).length);
      for (let i = 1; i < log.length; i += 1) expect(log[i - 1].at >= log[i].at).toBe(true);
    });
  });
});

describe('X7 on the mounted page', () => {
  const db = getSeedDB();
  const seed = getIntegrationsSeed();
  const { connectors } = getCustomerDataSeed();
  const adminId = stakeholderForRole('Platform Admin', db.stakeholders);
  const managerId = stakeholderForRole('Campaign Manager', db.stakeholders);
  const managerName = db.stakeholders.find((s) => s.id === managerId)?.name as string;
  const failed = connectors.find((c) => c.status === 'Failed') as Connector;
  const delayed = connectors.find((c) => c.status === 'Delayed') as Connector;
  const unowned = connectors.find((c) => c.ownerStakeholderId === '') as Connector;
  const managerOwned = connectors.find((c) => c.ownerStakeholderId === managerId && c.status === 'Healthy') as Connector;
  const [routed, selfRaised] = seed.changes.filter((c) => c.status === 'Pending approval');

  const view = {} as {
    connectors: Connector[];
    mappings: ConnectorMapping[];
    runs: ConnectorRun[];
    targets: TargetTable[];
    changes: ChangeRequest[];
    notifications: Notification[];
  };

  /* Reads the same collections M2.2 and the notification bell read. */
  function Probe() {
    view.connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors).records;
    view.mappings = useCollection<ConnectorMapping>(INTEGRATION_COLLECTIONS.mappings, seed.mappings).records;
    view.runs = useCollection<ConnectorRun>(INTEGRATION_COLLECTIONS.runs, seed.runs).records;
    view.targets = useCollection<TargetTable>(INTEGRATION_COLLECTIONS.targets, seed.targets).records;
    view.changes = useCollection<ChangeRequest>(INTEGRATION_COLLECTIONS.changes, seed.changes).records;
    view.notifications = useCollection<Notification>('notifications', getSeedDB().notifications).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}, withDemoControls = false) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(
              DataProvider,
              null,
              h(TooltipProvider, null, h(ConnectorAlertWatcher), h(ScopeTo, { scope, children: h(IntegrationsPage) }), h(Probe), withDemoControls ? h(DemoControls) : null),
            ),
          ),
        ),
      ) as never,
    );
  };
  /* The store persists after each write, so a remount is a sign-in as someone else. */
  const signInAs = (path: string, role: AppRole, scope: Scope = {}) => {
    cleanup();
    return mount(path, role, scope);
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (buttonName: string | RegExp) => fireEvent.click(screen.getByRole('button', { name: buttonName }));
  const row = (list: string, id: string) =>
    screen.queryAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const connector = (id: string) => view.connectors.find((c) => c.id === id) as Connector;
  const change = (id: string) => view.changes.find((c) => c.id === id) as ChangeRequest;
  const liveRows = (id: string) => view.mappings.find((m) => m.connectorId === id)?.rows;
  const alertsFor = (id: string) => view.notifications.filter((n) => n.id.startsWith(`NTF-CON-${id}-`));

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('page shell', () => {
    it('shows the active scope, says it is simulated, and names the stand-in role', () => {
      mount('/integrations', 'Platform Admin', { brandId: db.brands[0].id });
      expect(screen.getByText(new RegExp(`Scope: ${db.brands[0].name}`))).toBeInTheDocument();
      expect(screen.getByText(/No live connector exists/)).toBeInTheDocument();
      expect(screen.getByText(/stand in for the integration engineer/)).toBeInTheDocument();
    });

    it('says that business unit and region do not narrow connectors', () => {
      mount('/integrations', 'CMO', { regionId: db.regions[0].id });
      expect(screen.getByText(/do not narrow this page/)).toBeInTheDocument();
    });

    it('opens every tab on seeded data, for every role that can reach it', () => {
      for (const role of ['CMO', 'Campaign Manager', 'Legal/Compliance Reviewer', 'Platform Admin'] as const) {
        for (const tab of ['registry', 'mapping', 'monitoring', 'replay', 'changes']) {
          signInAs(`/integrations?tab=${tab}`, role);
          expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
        }
      }
    });
  });

  describe('FR-X7.01 registry', () => {
    it('shows source, target, owner, schedule, status and last error on the row', () => {
      mount('/integrations');
      const cells = within(row('connectors', failed.id));
      for (const text of [failed.name, failed.schedule, 'Failed', failed.lastError as string]) {
        expect(cells.getByText(text)).toBeInTheDocument();
      }
      expect(cells.getAllByText(failed.target).length).toBeGreaterThan(0);
      expect(within(row('connectors', unowned.id)).getByText('No owner')).toBeInTheDocument();
    });

    it('blocks enabling the unowned connector, and a click on the switch does nothing', () => {
      mount(`/integrations?connector=${unowned.id}`, 'Platform Admin');
      expect(screen.getByTestId('enable-blockers')).toHaveTextContent('Assign an owner before enabling this connector.');
      const toggle = screen.getByRole('switch', { name: 'Enabled' });
      expect(toggle).toBeDisabled();
      fireEvent.click(toggle);
      expect(connector(unowned.id).enabled).toBe(false);
    });

    it('enables it once an owner is assigned', () => {
      mount(`/integrations?connector=${unowned.id}`, 'Platform Admin');
      pick('Owner', new RegExp(managerName));
      click('Save owner');
      expect(connector(unowned.id).ownerStakeholderId).toBe(managerId);
      expect(screen.queryByTestId('enable-blockers')).not.toBeInTheDocument();

      const toggle = screen.getByRole('switch', { name: 'Enabled' });
      expect(toggle).not.toBeDisabled();
      fireEvent.click(toggle);
      expect(connector(unowned.id).enabled).toBe(true);
      expect(within(row('connectors', unowned.id)).getByText(managerName)).toBeInTheDocument();
    });

    it('gives a role outside configuration no owner control and no switch', () => {
      mount(`/integrations?connector=${unowned.id}`, 'CMO');
      expect(screen.queryByRole('combobox', { name: 'Owner' })).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Enabled' })).toBeDisabled();
      expect(screen.getByText('Only a Platform Admin can enable a connector.')).toBeInTheDocument();
    });

    it('opens a connector from the alert link', () => {
      mount(`/integrations?connector=${failed.id}`);
      const panel = within(screen.getByTestId('connector-panel'));
      expect(panel.getByRole('heading', { name: failed.name })).toBeInTheDocument();
      expect(panel.getByTestId('failure-notice')).toBeInTheDocument();
    });

    it('sorts, filters and exports the list', () => {
      mount('/integrations');
      type('Search connectors', failed.system);
      expect(screen.getAllByTestId('connectors-row')).toHaveLength(1);
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ Connector: failed.name, Status: 'Failed', 'Last error': failed.lastError });
      expect(rows[0]).not.toHaveProperty('Actions');
    });

    it('narrows a connector to a brand and honours the brand scope', () => {
      const [first, second] = db.brands;
      mount(`/integrations?connector=${managerOwned.id}`, 'Platform Admin');
      fireEvent.click(screen.getByRole('checkbox', { name: `Covers ${first.name}` }));
      click('Save coverage');
      expect(connector(managerOwned.id).brandIds).toEqual([first.id]);
      expect(within(row('connectors', managerOwned.id)).getByText(first.name)).toBeInTheDocument();

      signInAs('/integrations', 'CMO', { brandId: first.id });
      expect(row('connectors', managerOwned.id)).toBeDefined();

      signInAs(`/integrations?connector=${managerOwned.id}`, 'CMO', { brandId: second.id });
      expect(row('connectors', managerOwned.id)).toBeUndefined();
      expect(screen.getByTestId('connector-out-of-scope')).toHaveTextContent(managerOwned.name);
      expect(row('connectors', failed.id)).toBeDefined();
    });

    it('will not narrow an identity connector', () => {
      const identity = connectors.find((c) => c.category === 'Identity') as Connector;
      mount(`/integrations?connector=${identity.id}`, 'Platform Admin');
      fireEvent.click(screen.getByRole('checkbox', { name: `Covers ${db.brands[0].name}` }));
      expect(screen.getByText(/runs across brands/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save coverage' })).toBeDisabled();
      expect(connector(identity.id).brandIds).toEqual([]);
    });
  });

  describe('FR-X7.02 field mapping', () => {
    const path = `/integrations?tab=mapping&connector=${delayed.id}`;
    const save = () => click('Save and request approval');
    const reason = 'Correct the points source';

    it('shows source and target fields with their types and the failed check', () => {
      mount(path);
      expect(screen.getAllByTestId('mapping-row')).toHaveLength(seed.mappings.find((m) => m.connectorId === delayed.id)?.rows.length as number);
      expect(screen.getByTestId('mapping-issue')).toHaveTextContent('Type mismatch: points_balance is string, points is integer.');
    });

    it('blocks saving on a type mismatch, keeps the entries, and saves once corrected', () => {
      mount(path, 'Platform Admin');
      const before = view.changes.length;
      type('Reason for the change', reason);
      save();
      expect(screen.getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(screen.getByRole('alert')).toHaveTextContent('Type mismatch');
      expect(view.changes).toHaveLength(before);
      expect(screen.getByLabelText('Reason for the change')).toHaveValue(reason);

      pick('Source field 3', 'points_total');
      expect(screen.queryByTestId('mapping-issue')).not.toBeInTheDocument();
      save();
      expect(view.changes).toHaveLength(before + 1);
      expect(view.changes[0]).toMatchObject({ kind: 'Mapping', status: 'Pending approval', raisedBy: adminId, reason });
    });

    it('blocks a mismatch introduced on a clean mapping', () => {
      mount(`/integrations?tab=mapping&connector=${failed.id}`, 'Platform Admin');
      const before = view.changes.length;
      pick('Target field 3', 'currency_code');
      expect(screen.getAllByTestId('mapping-issue')[0]).toHaveTextContent('Type mismatch: order_total is decimal, currency_code is string.');
      type('Reason for the change', reason);
      save();
      expect(view.changes).toHaveLength(before);
    });

    it('adds and removes a field', () => {
      mount(`/integrations?tab=mapping&connector=${failed.id}`, 'Platform Admin');
      const count = screen.getAllByTestId('mapping-row').length;
      click('Add field');
      expect(screen.getAllByTestId('mapping-row')).toHaveLength(count + 1);
      expect(screen.getByTestId('mapping-issue')).toHaveTextContent('Choose a source and a target field.');
      click(`Remove row ${count + 1}`);
      expect(screen.getAllByTestId('mapping-row')).toHaveLength(count);
    });

    it('is read only for a role that cannot propose a change', () => {
      mount(path, 'CMO');
      expect(screen.queryByRole('button', { name: 'Save and request approval' })).not.toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Source field 1' })).toBeDisabled();
    });
  });

  describe('FR-X7.03 monitoring', () => {
    const path = (id: string) => `/integrations?tab=monitoring&connector=${id}`;
    /* ADMIN-002: a failed run is simulated from Administration > Demo controls. */
    const simulate = (id: string) => {
      const group = within(screen.getByRole('group', { name: 'Integrations' }));
      fireEvent.keyDown(group.getByRole('combobox', { name: 'Connector' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getByRole('option', { name: connector(id).name }));
      fireEvent.click(group.getByRole('button', { name: 'Simulate a failed run' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Simulate' }));
    };

    it('raises one alert to the owner, shows its state, and a repeat failure adds none', () => {
      mount(path(failed.id), 'Platform Admin', {}, true);
      expect(alertsFor(failed.id)).toHaveLength(1);
      expect(alertsFor(failed.id)[0].recipientStakeholderId).toBe(failed.ownerStakeholderId);
      const state = within(screen.getByTestId('alert-state'));
      expect(state.getByText('Sent')).toBeInTheDocument();
      expect(state.getByText(new RegExp(`Sent to ${managerName}`))).toBeInTheDocument();
      expect(state.getByText(/1 alert on record/)).toBeInTheDocument();

      const runs = view.runs.length;
      simulate(failed.id);
      simulate(failed.id);
      expect(view.runs).toHaveLength(runs + 2);
      expect(connector(failed.id).status).toBe('Failed');
      expect(alertsFor(failed.id)).toHaveLength(1);
      expect(connectorAlertsDue(view.connectors, view.notifications)).toEqual([]);
      expect(state.getByText(/Alerts due now, across all connectors: 0/)).toBeInTheDocument();
    });

    it('takes a healthy connector to Failed only above its threshold, with one alert', () => {
      const limit = thresholdFor(seed, managerOwned.id).maxConsecutiveFailures;
      mount(path(managerOwned.id), 'Platform Admin', {}, true);
      for (let i = 0; i < limit; i += 1) simulate(managerOwned.id);
      expect(connector(managerOwned.id).status).toBe('Delayed');
      expect(alertsFor(managerOwned.id)).toHaveLength(0);
      simulate(managerOwned.id);
      expect(connector(managerOwned.id).status).toBe('Failed');
      expect(alertsFor(managerOwned.id)).toHaveLength(1);
      expect(alertsFor(managerOwned.id)[0].recipientStakeholderId).toBe(managerOwned.ownerStakeholderId);
      simulate(managerOwned.id);
      expect(alertsFor(managerOwned.id)).toHaveLength(1);
    });

    it('shows governed tiles, thresholds, the trend and the run history', () => {
      mount(path(failed.id));
      const tiles = screen.getAllByTestId('governed-tile');
      expect(tiles).toHaveLength(4);
      expect(within(tiles[0]).getByText('Simulated run log')).toBeInTheDocument();
      expect(within(tiles[0]).getByText(/24 hours to/)).toBeInTheDocument();
      expect(within(row('thresholds', failed.id)).getByText(/Breached/)).toBeInTheDocument();
      expect(screen.getByTestId('trend-text')).toHaveTextContent('Failures rising');
      expect(screen.getByTestId('rows-chart').querySelector('svg')).not.toBeNull();
      expect(screen.getByTestId('latency-chart').querySelector('svg')).not.toBeNull();
      /* The latency limit sits above every seeded run, so it needs the axis to reach it. */
      expect(screen.getByTestId('rows-chart').querySelector('.recharts-reference-line')).not.toBeNull();
      expect(screen.getByTestId('latency-chart').querySelector('.recharts-reference-line')).not.toBeNull();
      expect(screen.getAllByTestId('runs-row')).toHaveLength(RUN_LOG_LENGTH);
    });

    it('offers no simulation on the page, and the demo panel only to the Platform Admin (ADMIN-002)', () => {
      mount(path(failed.id), 'CMO', {}, true);
      expect(screen.queryByRole('button', { name: 'Simulate a failed run' })).not.toBeInTheDocument();
      signInAs(path(failed.id), 'Platform Admin');
      expect(screen.queryByRole('button', { name: 'Simulate a failed run' })).not.toBeInTheDocument();
    });
  });

  describe('global convention: a failed integration', () => {
    it.each(['registry', 'monitoring', 'replay'])('shows the last successful sync and a retry button on the %s tab', (tab) => {
      mount(`/integrations?tab=${tab}&connector=${failed.id}`, 'Platform Admin');
      const notice = within(screen.getByTestId('failure-notice'));
      expect(notice.getByText(`Last successful sync: ${fmtStamp(failed.lastSuccessAt)} UTC`)).toBeInTheDocument();
      expect(notice.getByRole('button', { name: 'Retry' })).toBeEnabled();
    });

    it('still shows the button to a read only role, disabled, with the reason', () => {
      mount(`/integrations?connector=${failed.id}`, 'CMO');
      const notice = within(screen.getByTestId('failure-notice'));
      expect(notice.getByRole('button', { name: 'Retry' })).toBeDisabled();
      expect(notice.getByText(/Only the connector owner/)).toBeInTheDocument();
    });
  });

  describe('FR-X7.04 retry and replay', () => {
    const path = (id: string) => `/integrations?tab=replay&connector=${id}`;
    const failedTable = () => view.targets.find((t) => t.connectorId === failed.id) as TargetTable;

    it('a retry moves the failed connector to Healthy in the collection M2.2 reads', () => {
      mount(`/integrations?connector=${failed.id}`, 'Campaign Manager');
      fireEvent.click(within(screen.getByTestId('failure-notice')).getByRole('button', { name: 'Retry' }));
      const live = connector(failed.id);
      expect(live.status).toBe('Healthy');
      expect(live.lastError).toBeUndefined();
      expect(live.lastSuccessAt).toBe(DEMO_NOW_ISO);
      expect(screen.queryByTestId('failure-notice')).not.toBeInTheDocument();
      expect(view.runs[0]).toMatchObject({ kind: 'Retry', connectorId: failed.id, outcome: 'Succeeded', rowsSkipped: 2 });
      expect(targetIntegrity(failedTable().rows).duplicates).toBe(0);
      expect(alertsFor(failed.id)).toHaveLength(1);

      signInAs(`/integrations?tab=monitoring&connector=${failed.id}`, 'CMO');
      expect(connector(failed.id).status).toBe('Healthy');
      expect(within(screen.getByTestId('alert-state')).getByText(/has since recovered/)).toBeInTheDocument();
    });

    it('a retry from the registry row works too, and a read only role cannot use it', () => {
      mount('/integrations', 'CMO');
      const button = within(row('connectors', failed.id)).getByRole('button', { name: `Retry ${failed.name}` });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(connector(failed.id).status).toBe('Failed');

      signInAs('/integrations', 'Platform Admin');
      click(`Retry ${failed.name}`);
      expect(connector(failed.id).status).toBe('Healthy');
    });

    it('replays a range, then a second replay writes nothing and reports the skips', () => {
      mount(path(failed.id), 'Platform Admin');
      const before = failedTable().rows.length;
      const preview = screen.getByTestId('replay-preview').textContent as string;
      const [, read, write, skip] = /holds (\d+) rows: (\d+) to write, (\d+) to skip/.exec(preview) as RegExpExecArray;
      expect(Number(write)).toBeGreaterThan(0);

      click('Run replay');
      expect(view.runs[0]).toMatchObject({ kind: 'Replay', rowsRead: Number(read), rowsWritten: Number(write), rowsSkipped: Number(skip) });
      expect(failedTable().rows).toHaveLength(before + Number(write));
      expect(connector(failed.id).status).toBe('Failed');
      expect(screen.getByTestId('replay-preview')).toHaveTextContent(`0 to write, ${read} to skip as duplicates`);

      const target = failedTable().rows.length;
      click('Run replay');
      expect(view.runs[0]).toMatchObject({ kind: 'Replay', rowsWritten: 0, rowsSkipped: Number(read) });
      expect(failedTable().rows).toHaveLength(target);
      expect(targetIntegrity(failedTable().rows).duplicates).toBe(0);
      expect(within(screen.getByTestId('target-integrity')).getByText('Duplicate keys').nextSibling).toHaveTextContent('0');
      expect(within(row('recoveries', view.runs[0].id)).getAllByText(read).length).toBeGreaterThan(0);
    });

    it('stops a bad range next to the field, keeps it, and writes nothing', () => {
      mount(path(failed.id), 'Platform Admin');
      const before = view.runs.length;
      type('From', TODAY);
      type('To', '2026-01-01');
      click('Run replay');
      expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.');
      expect(screen.getByLabelText('To')).toHaveValue('2026-01-01');
      expect(view.runs).toHaveLength(before);
    });

    it('shows the seeded replay, which skipped every row', () => {
      mount(path(failed.id));
      const seeded = seed.runs.find((r) => r.kind === 'Replay') as ConnectorRun;
      expect(seeded.rowsSkipped).toBe(seeded.rowsRead);
      expect(within(row('recoveries', seeded.id)).getByText(db.stakeholders.find((s) => s.id === adminId)?.name as string)).toBeInTheDocument();
    });
  });

  describe('FR-X7.05 change control', () => {
    const path = '/integrations?tab=changes';
    const review = (id: string) => click(`Review ${id}`);
    const dialog = () => within(screen.getByRole('dialog'));

    it('does not deploy a schedule change until the system owner approves it', () => {
      const live = managerOwned.schedule;
      mount(path, 'Platform Admin');
      click('Propose schedule change');
      pick('Connector', managerOwned.name);
      pick('New schedule', 'Weekly');
      type('Reason for the change', 'Cut the sync cost');
      click('Request approval');
      expect(connector(managerOwned.id).schedule).toBe(live);
      const raised = view.changes[0];
      expect(raised).toMatchObject({ status: 'Pending approval', connectorId: managerOwned.id });

      review(raised.id);
      expect(dialog().getByTestId('decision-blocker')).toHaveTextContent(/You raised this/);
      const approve = dialog().getByRole('button', { name: 'Approve and deploy' });
      expect(approve).toBeDisabled();
      fireEvent.click(approve);
      expect(connector(managerOwned.id).schedule).toBe(live);

      signInAs(path, 'Campaign Manager');
      review(raised.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Approve and deploy' }));
      expect(connector(managerOwned.id).schedule).toBe('Weekly');
      expect(change(raised.id)).toMatchObject({ status: 'Deployed', decidedBy: managerId });
      expect(change(raised.id).history.map((e) => e.action)).toEqual(['Raised', 'Approved', 'Deployed']);
      expect(screen.getAllByTestId('change-log-row').some((r) => r.textContent?.includes(raised.id))).toBe(true);
    });

    it('keeps the live mapping as it was until approval, through the mapping tab', () => {
      const mappingPath = `/integrations?tab=mapping&connector=${delayed.id}`;
      mount(mappingPath, 'Platform Admin');
      const before = liveRows(delayed.id);
      pick('Source field 3', 'points_total');
      type('Reason for the change', 'Source type drifted');
      click('Save and request approval');
      expect(liveRows(delayed.id)).toEqual(before);
      expect(screen.getByTestId('open-mapping-change')).toHaveTextContent('stays in force');
      expect(screen.getByRole('combobox', { name: 'Source field 3' })).toHaveTextContent('points_balance');
      const raised = view.changes[0];

      signInAs(path, 'Campaign Manager');
      review(raised.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Approve and deploy' }));
      expect(liveRows(delayed.id)?.find((r) => r.targetField === 'points')?.sourceField).toBe('points_total');
      expect(view.mappings.find((m) => m.connectorId === delayed.id)?.version).toBe(2);

      signInAs(mappingPath, 'CMO');
      expect(screen.queryByTestId('mapping-issue')).not.toBeInTheDocument();
    });

    it('stops anyone but the system owner deciding', () => {
      mount(path, 'Platform Admin');
      review(routed.id);
      expect(dialog().getByTestId('decision-blocker')).toHaveTextContent(/You raised this/);

      signInAs(path, 'Legal/Compliance Reviewer');
      review(routed.id);
      expect(dialog().getByTestId('decision-blocker')).toHaveTextContent(`Only the system owner, ${managerName}, can decide this.`);
      expect(dialog().getByRole('button', { name: 'Approve and deploy' })).toBeDisabled();
      expect(dialog().getByRole('button', { name: 'Reject' })).toBeDisabled();
    });

    it('stops an owner approving a change they raised, until another owner takes it', () => {
      const liveSchedule = connectors.find((c) => c.id === selfRaised.connectorId)?.schedule;
      mount(path, 'Platform Admin');
      review(selfRaised.id);
      expect(dialog().getByTestId('decision-blocker')).toHaveTextContent('You raised this, so the VP of Digital Marketing decides it.');
      const approve = dialog().getByRole('button', { name: 'Approve and deploy' });
      expect(approve).toBeDisabled();
      fireEvent.click(approve);
      expect(change(selfRaised.id).status).toBe('Pending approval');
      expect(connector(selfRaised.connectorId).schedule).toBe(liveSchedule);

      signInAs(`/integrations?connector=${selfRaised.connectorId}`, 'Platform Admin');
      pick('Owner', new RegExp(managerName));
      click('Save owner');

      signInAs(path, 'Campaign Manager');
      review(selfRaised.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Approve and deploy' }));
      expect(connector(selfRaised.connectorId).schedule).toBe('Every 6 hours');
    });

    it('a rejection needs a reason and deploys nothing', () => {
      const before = seed.mappings.find((m) => m.connectorId === routed.connectorId)?.rows;
      mount(path, 'Campaign Manager');
      review(routed.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Reject' }));
      expect(dialog().getByRole('alert')).toHaveTextContent('Say why this change is rejected.');
      expect(change(routed.id).status).toBe('Pending approval');

      type('Decision note', 'Not this quarter');
      fireEvent.click(dialog().getByRole('button', { name: 'Reject' }));
      expect(change(routed.id).status).toBe('Rejected');
      expect(liveRows(routed.connectorId)).toEqual(before);
    });

    it('lets the person who raised a change withdraw it', () => {
      mount(path, 'Platform Admin');
      review(routed.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Withdraw' }));
      expect(change(routed.id).status).toBe('Withdrawn');
    });

    it('records a security review without deciding anything', () => {
      mount(path, SECURITY_REVIEW_ROLE);
      review(routed.id);
      fireEvent.click(dialog().getByRole('button', { name: 'Record security review' }));
      expect(change(routed.id)).toMatchObject({ status: 'Pending approval' });
      expect(change(routed.id).securityReviewedBy).toBeTruthy();
      expect(dialog().queryByRole('button', { name: 'Record security review' })).not.toBeInTheDocument();
    });

    it('shows a second open change as blocked, next to the field, and keeps the entries', () => {
      mount(path, 'Campaign Manager');
      click('Propose schedule change');
      pick('Connector', connectors.find((c) => c.id === selfRaised.connectorId)?.name as string);
      pick('New schedule', 'Weekly');
      type('Reason for the change', 'A second go');
      const before = view.changes.length;
      click('Request approval');
      expect(view.changes).toHaveLength(before);
      expect(screen.getByRole('alert')).toHaveTextContent(selfRaised.id);
      expect(screen.getByLabelText('Reason for the change')).toHaveValue('A second go');
    });

    it('lists, filters and exports changes and the log, in scope', () => {
      mount(path);
      expect(screen.getAllByTestId('changes-row')).toHaveLength(seed.changes.length);
      expect(screen.getAllByTestId('change-log-row')).toHaveLength(seed.changes.flatMap((c) => c.history).length);
      fireEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0]);
      const [file, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(file).toBe('changes.csv');
      expect(rows).toHaveLength(seed.changes.length);
    });
  });

  it('writes an audit entry for each write, through the store', () => {
    mount(`/integrations?connector=${failed.id}`, 'Platform Admin');
    fireEvent.click(within(screen.getByTestId('failure-notice')).getByRole('button', { name: 'Retry' }));
    cleanup();
    const stored = JSON.parse(localStorage.getItem('marcomm-store:default') as string) as { audit: { action: string; actorStakeholderId: string }[] };
    const actions = stored.audit.map((a) => a.action);
    expect(actions).toContain(`${DATA_COLLECTIONS.connectors}.updated`);
    expect(actions).toContain(`${INTEGRATION_COLLECTIONS.runs}.created`);
    expect(actions).toContain(`${INTEGRATION_COLLECTIONS.targets}.updated`);
    expect(stored.audit.find((a) => a.action.startsWith(DATA_COLLECTIONS.connectors))?.actorStakeholderId).toBe(adminId);
  });
});
