/**
 * The demo clock is the active pack's as-of date, resolved once at load, and module
 * logic writes dates as distances from it. On the August clock every helper gives the
 * literal the code held before; on a company's clock the same records move with it.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  daysAfter, demoAt, demoDate, demoMonthDay, demoQuarterStart, demoWeek, demoYearDate, packClock, quarterLabelOf,
} from '@/lib/demoClock';
import { DEMO_PACKS, PACK_CLOCKS, type DemoPackId } from '@/lib/demoPack';
import { ANCHORED_PACKS, PACK_ANCHOR, assertPackAnchor, packAnchorMismatch } from '@/data/seed/packs/_shared';

const AUGUST = '2026-08-13';
const PACKS = Object.keys(DEMO_PACKS) as DemoPackId[];

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe('the helpers, on the August clock', () => {
  it('give back the literals the modules and pages held', () => {
    expect(demoDate(0, AUGUST)).toBe(AUGUST);
    expect(demoDate(-3, AUGUST)).toBe('2026-08-10');
    expect(demoDate(321, AUGUST)).toBe('2027-06-30');
    expect(demoDate(-948, AUGUST)).toBe('2024-01-08');
    expect(demoAt(-1, '02:00', AUGUST)).toBe('2026-08-12T02:00:00Z');
    expect(demoAt(-10, undefined, AUGUST)).toBe('2026-08-03T09:00:00Z');
    /* Calendar month, goal editor and the planning reviews. */
    expect(demoMonthDay(0, 1, AUGUST)).toBe('2026-08-01');
    expect(demoMonthDay(1, 0, AUGUST)).toBe('2026-08-31');
    expect(demoMonthDay(1, 1, AUGUST)).toBe('2026-09-01');
    expect(demoMonthDay(-7, 3, AUGUST)).toBe('2026-01-03');
    expect(demoMonthDay(-1, 1, AUGUST)).toBe('2026-07-01');
    expect(demoYearDate(12, 31, 0, AUGUST)).toBe('2026-12-31');
    expect(demoYearDate(1, 8, -2, AUGUST)).toBe('2024-01-08');
    /* The weekly runs and the connector weeks are Mondays. */
    expect([-5, -4, -3, -2, -1, 0].map((w) => demoWeek(w, AUGUST))).toEqual(
      ['2026-07-06', '2026-07-13', '2026-07-20', '2026-07-27', '2026-08-03', '2026-08-10'],
    );
    expect(demoWeek(-9, AUGUST)).toBe('2026-06-08');
    /* The quarter lock, the quarterly runs and the retired goal's review. */
    expect(demoQuarterStart(-1, AUGUST)).toBe('2026-04-01');
    expect(quarterLabelOf(demoQuarterStart(-1, AUGUST))).toBe('Q2 2026');
    expect([-3, -2, -1, 0].map((q) => demoQuarterStart(q, AUGUST))).toEqual(['2025-10-01', '2026-01-01', '2026-04-01', '2026-07-01']);
    expect(daysAfter(demoQuarterStart(0, AUGUST), 1)).toBe('2026-07-02');
  });

  it('keep a Monday a Monday on a Saturday clock, and cross a year end', () => {
    expect(demoWeek(0, '2026-10-31')).toBe('2026-10-26');
    expect(demoWeek(0, '2026-10-26')).toBe('2026-10-26');
    expect(demoQuarterStart(1, '2026-11-06')).toBe('2027-01-01');
    expect(demoMonthDay(2, 15, '2026-11-06')).toBe('2027-01-15');
  });
});

describe('the clock per pack', () => {
  it('runs the default pack, on 2026-08-13, in the test suite', async () => {
    const { TODAY, DEMO_NOW_ISO } = await import('@/data/selectors/campaignSelectors');
    expect(TODAY).toBe(AUGUST);
    expect(DEMO_NOW_ISO).toBe(`${AUGUST}T23:59:59Z`);
    expect(packClock('default')).toBe(AUGUST);
  });

  it.each(PACKS.map((pack) => [pack]))('resolves TODAY to the %s pack\'s clock', async (pack) => {
    vi.stubEnv('VITE_DEMO_PACK', pack);
    vi.resetModules();
    const { TODAY, DEMO_NOW_ISO, DEMO_NOW_MS } = await import('@/data/selectors/campaignSelectors');
    expect(TODAY).toBe(PACK_CLOCKS[pack]);
    expect(DEMO_NOW_ISO).toBe(`${PACK_CLOCKS[pack]}T23:59:59Z`);
    expect(DEMO_NOW_MS).toBe(Date.parse(`${PACK_CLOCKS[pack]}T23:59:59Z`));
  });

  it('follows the stored company over the env var', async () => {
    vi.stubEnv('VITE_DEMO_PACK', 'cpg');
    localStorage.setItem('marcomm-company', 'hospitality');
    vi.resetModules();
    const { TODAY } = await import('@/data/selectors/campaignSelectors');
    expect(TODAY).toBe('2026-11-06');
  });

  it('keeps the first four packs on the anchor and gives each company its own date', () => {
    for (const pack of ANCHORED_PACKS) expect(PACK_CLOCKS[pack], pack).toBe(PACK_ANCHOR);
    expect(PACK_CLOCKS.cpg).toBe('2026-10-31');
    expect(PACK_CLOCKS.hospitality).toBe('2026-11-06');
    expect(PACK_CLOCKS.itservices).toBe('2026-11-05');
  });

  it('moves module dates with a company clock, the same distance from today', async () => {
    vi.stubEnv('VITE_DEMO_PACK', 'cpg');
    vi.resetModules();
    const [{ MIX_PERIODS }, { REVIEW_QUARTER }, { MISSED_RUN_DATE }] = await Promise.all([
      import('@/data/enterprise/channels'),
      import('@/data/enterprise/accessReview'),
      import('@/data/enterprise/scorecard'),
    ]);
    expect(MIX_PERIODS.map((p) => p.id)).toEqual(['2026-Q4', '2026-Q3', '2026-Q2', '2026-Q1', '2025-Q4']);
    expect(REVIEW_QUARTER).toBe('Q4 2026');
    expect(MISSED_RUN_DATE).toBe('2026-10-26');
  }, 60_000);
});

describe('the pack anchor check', () => {
  it('is quiet while an anchored pack runs on the anchor', () => {
    for (const pack of ANCHORED_PACKS) expect(packAnchorMismatch(PACK_ANCHOR, pack)).toBeNull();
  });

  it('fires when an anchored pack runs on another date', () => {
    expect(packAnchorMismatch('2026-09-01', 'cloud')).toMatch(/no longer matches/);
    expect(() => assertPackAnchor('2026-09-01', 'default')).toThrow(/PACK_ANCHOR/);
  });

  it('does not fire while a company is active', () => {
    for (const pack of ['cpg', 'hospitality', 'itservices'] as const) {
      expect(packAnchorMismatch(PACK_CLOCKS[pack], pack)).toBeNull();
      expect(() => assertPackAnchor(PACK_CLOCKS[pack], pack)).not.toThrow();
    }
  });
});
