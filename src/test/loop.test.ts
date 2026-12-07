/**
 * The learning loop's shared seed and statistics. The seeded states exist so
 * each module's acceptance check has a record to show, so they are pinned here
 * on every pack.
 */

import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import { getEnterpriseDB } from '@/data/enterprise';
import {
  assertLoopLinks,
  confidenceFor,
  effectVisible,
  getLoopSeed,
  requiredSamplePerArm,
  testResult,
} from '@/data/enterprise/loop';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

describe.each(PACKS)('learning loop seed on the %s pack', (pack) => {
  const seed = getLoopSeed(pack);

  it('has no dangling links', () => {
    expect(assertLoopLinks(seed, getPackDB(pack), getEnterpriseDB(pack))).toEqual([]);
  });

  it('seeds enough programs to show every state', () => {
    expect(seed.programs.length).toBeGreaterThanOrEqual(6);
    expect(seed.programs.some((p) => p.status === 'Draft' && p.criteria.length === 0)).toBe(true);
    expect(seed.programs.some((p) => p.status === 'Closed')).toBe(true);
  });

  it('FR-8.2.05: leaves one complete test with no decision for the agenda', () => {
    const open = seed.tests.filter((t) => t.status === 'Complete' && !t.decisionId);
    expect(open).toHaveLength(1);
    expect(testResult(open[0])?.significant).toBe(true);
  });

  it('FR-8.2.04: seeds an inconclusive completed test', () => {
    const results = seed.tests.filter((t) => t.status === 'Complete').map(testResult);
    expect(results.some((r) => r?.significant === false)).toBe(true);
  });

  it('FR-9.2.05: seeds a decision past its follow-up date with no outcome', () => {
    expect(seed.decisions.some((d) => !d.outcome && d.nextReviewDate < '2026-08-13')).toBe(true);
  });

  it('FR-9.3.03: seeds a stop decision still missing its stop record', () => {
    const stops = seed.decisions.filter((d) => d.decision === 'Stop');
    const missing = stops.filter((d) => !seed.stopRecords.some((r) => r.decisionId === d.id));
    expect(stops.length).toBeGreaterThanOrEqual(2);
    expect(missing).toHaveLength(1);
  });

  it('FR-9.2.03: every fix decision has a test window', () => {
    for (const decision of seed.decisions.filter((d) => d.decision === 'Fix')) {
      expect(decision.testWindow, decision.id).toBeDefined();
    }
  });

  it('seeds a test in every status', () => {
    expect(new Set(seed.tests.map((t) => t.status))).toEqual(
      new Set(['Planned', 'Running', 'Complete', 'Stopped']),
    );
  });

  it('SC-07: every test counts in a unit its KPI supports', () => {
    const { kpiDefinitions } = getEnterpriseDB(pack);
    for (const test of seed.tests) {
      const kpi = kpiDefinitions.find((k) => k.id === test.primaryKpiId);
      expect(kpi?.units, test.id).toContain(test.unit);
    }
  });

  it('SC-07: a B2B brand tests per account and never by geography', () => {
    const edb = getEnterpriseDB(pack);
    for (const test of seed.tests) {
      const model = edb.brandProfiles.find((b) => b.brandId === test.brandId)?.businessModel;
      if (model !== 'B2B') continue;
      expect(test.unit, test.id).toBe('account');
      expect(test.design, test.id).not.toBe('Geo');
    }
  });
});

describe('statistics', () => {
  const arm = (exposed: number, conversions: number) => ({ exposed, conversions });

  it('flags a clear lift as significant with an interval above zero', () => {
    const result = testResult({ control: arm(40_000, 1600), treatment: arm(40_000, 1840) });
    expect(result?.significant).toBe(true);
    expect(result?.liftPct).toBeCloseTo(15, 5);
    expect(result?.ciLowPct).toBeGreaterThan(0);
    expect(result?.pValue).toBeLessThan(0.001);
  });

  it('does not call a small difference significant, and its interval crosses zero', () => {
    const result = testResult({ control: arm(40_000, 1600), treatment: arm(40_000, 1629) });
    expect(result?.significant).toBe(false);
    expect(result?.ciLowPct).toBeLessThan(0);
    expect(result?.ciHighPct).toBeGreaterThan(0);
  });

  it('matches a known p-value', () => {
    const result = testResult({ control: arm(1000, 100), treatment: arm(1000, 130) });
    expect(result?.pValue).toBeCloseTo(0.0355, 3);
  });

  it('returns nothing before any exposure', () => {
    expect(testResult({ control: arm(0, 0), treatment: arm(0, 0) })).toBeNull();
  });

  it('sizes a sample that grows as the effect shrinks', () => {
    const coarse = requiredSamplePerArm(4, 20);
    const fine = requiredSamplePerArm(4, 10);
    expect(fine).toBeGreaterThan(coarse * 3);
    expect(fine).toBeLessThanOrEqual(40_000);
  });

  it('FR-8.2.03: hides the estimate until the end date or an approved early stop', () => {
    const running = { status: 'Running' as const, endDate: '2026-09-11' };
    expect(effectVisible(running, '2026-08-13')).toBe(false);
    expect(effectVisible(running, '2026-09-11')).toBe(true);
    expect(effectVisible({ ...running, earlyStopApprovedBy: 'CMO' }, '2026-08-13')).toBe(true);
    expect(effectVisible({ status: 'Planned', endDate: '2026-01-01' }, '2026-08-13')).toBe(false);
    expect(effectVisible({ status: 'Complete', endDate: '2026-09-11' }, '2026-08-13')).toBe(true);
  });

  it('FR-8.1.06: only a significant completed test earns the tested label', () => {
    const seed = getLoopSeed('default');
    const proved = seed.tests.find((t) => t.status === 'Complete' && testResult(t)?.significant);
    if (!proved) throw new Error('no significant test');
    expect(confidenceFor(proved.primaryKpiId, proved.brandId, seed.tests)).toBe('Tested');
    expect(confidenceFor(proved.primaryKpiId, 'BRD-NONE', seed.tests)).toBe('Modelled');
  });
});
