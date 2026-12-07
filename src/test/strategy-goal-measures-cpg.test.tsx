/**
 * STRAT-005 on Meridian. Each goal is measured by its strategy's own measure, read from
 * the seed KPI's results: the Glow Pure margin goal reads "Gross margin 72.1% of 72.0%"
 * and the Sparkle Dish trade-spend goal "Trade spend 22.6% of gross sales, target 20.0%".
 * The pack's dictionary adds those two measures and drops the four CRM pipeline ones
 * (XC-B2B), and the New goal metric list offers exactly that dictionary. The other packs
 * keep the shared dictionary as it was.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import { KPI_DEFINITIONS } from '@/data/enterprise/catalogues';
import { validateGoalDraft } from '@/data/enterprise/strategy';
import { getPackDB } from '@/data/seed';
import { goalReading } from '@/components/strategy/goalShared';
import { activeDemoPackId } from '@/lib/demoPack';
import StrategyPage from '@/pages/StrategyPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const edb = getEnterpriseDB(PACK);
const db = getPackDB(PACK);
const PIPELINE = ['Pipeline created', 'Average deal value', 'Win rate', 'Sales cycle'];
const kpiOf = (kpiId: string) => edb.kpiDefinitions.find((k) => k.id === kpiId);
const goalOn = (start: string) => {
  const goal = edb.goals.find((g) => g.title.startsWith(start));
  if (!goal) throw new Error(`No goal starts "${start}"`);
  return goal;
};
const readingOf = (start: string) => {
  const goal = goalOn(start);
  return goalReading(goal, kpiOf(goal.kpiId));
};

describe('STRAT-005: Meridian goals are measured by their own measure', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('adds Gross margin % and Trade spend % of gross sales, and drops the four pipeline measures', () => {
    const names = edb.kpiDefinitions.map((k) => k.name);
    expect(names).toContain('Gross margin %');
    expect(names).toContain('Trade spend % of gross sales');
    for (const name of PIPELINE) expect(names, name).not.toContain(name);
    /* Not even for Sparkle Dish, the brand that also sells to retailer accounts. */
    for (const brand of db.brands) {
      expect(kpisForBrand(brand.id, edb).some((k) => PIPELINE.includes(k.name)), brand.name).toBe(false);
    }
    /* The shared ids keep their meaning: the pack only removes and appends. */
    for (const kpi of edb.kpiDefinitions.filter((k) => k.id <= 'KPD-010')) {
      /* SCORE-007 may hold a shared measure to some brands (`brandIds`); its meaning stays. */
      expect(kpi).toMatchObject(KPI_DEFINITIONS.find((k) => k.id === kpi.id) ?? {});
    }
  });

  it('reads the Glow Pure margin goal as "Gross margin 72.1% of 72.0%"', () => {
    const goal = goalOn('Hold Glow Pure India gross margin');
    expect(goal.id).toBe('GOL-001');
    expect(kpiOf(goal.kpiId)?.name).toBe('Gross margin %');
    expect(readingOf('Hold Glow Pure India gross margin')).toBe('Gross margin 72.1% of 72.0%');
  });

  it('reads the trade-spend goals against gross sales, lower being better', () => {
    expect(readingOf('Bring Sparkle Dish UK trade spend')).toBe('Trade spend 22.6% of gross sales, target 20.0%');
    expect(readingOf('Bring Hearth Tea US trade spend')).toBe('Trade spend 26.9% of gross sales, target 25.0%');
    expect(kpiOf(goalOn('Bring Sparkle Dish UK trade spend').kpiId)?.direction).toBe('down');
    expect(goalOn('Bring Sparkle Dish UK trade spend').commentary).toMatch(/^Behind plan/);
  });

  it('reads the Brightwash margin goal from its own results, not Brand consideration', () => {
    expect(readingOf('Lift Brightwash UK gross margin')).toBe('Gross margin 41.2% of 43.0%');
  });

  it('measures every goal by its strategy\'s seed KPI, never by a measure the pack does not offer', () => {
    for (const goal of edb.goals) {
      const kpi = kpiOf(goal.kpiId);
      expect(kpi, goal.id).toBeDefined();
      expect(['Subscription churn', 'Brand consideration', ...PIPELINE], goal.id).not.toContain(kpi?.name);
      /* The trend ends on the current value, as the review chart draws it. */
      expect(goal.trend[goal.trend.length - 1], goal.id).toBe(goal.currentValue);
    }
    expect(kpiOf(goalOn('Launch the lightweight serum').kpiId)?.name).toBe('Gross margin %');
    expect(kpiOf(goalOn('Grow repeat purchase').kpiId)?.name).toBe('Repeat purchase rate');
  });

  it('lets a new goal be set on the pack\'s measures only', () => {
    const draft = {
      title: 'Hold Silk Hair India gross margin',
      ownerStakeholderId: db.stakeholders[0].id,
      kpiId: 'KPD-011',
      targetValue: 60,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      focusAreaId: edb.focusAreas[0].id,
    };
    expect(validateGoalDraft(draft, edb.kpiDefinitions)).toEqual({});
    expect(validateGoalDraft({ ...draft, kpiId: 'KPD-003' }, edb.kpiDefinitions).kpiId).toBe(
      'Choose a metric from the KPI dictionary.',
    );
  });

  it('leaves the other packs on the shared dictionary and their goals as they were', () => {
    for (const pack of ['default', 'renewable', 'cloud', 'lifesciences', 'hospitality', 'itservices'] as const) {
      const other = getEnterpriseDB(pack);
      expect(other.kpiDefinitions, pack).toBe(KPI_DEFINITIONS);
      expect(other.kpiDefinitions.map((k) => k.name), pack).toContain('Win rate');
    }
    expect(getEnterpriseDB('default').goals[0]).toMatchObject({ kpiId: 'KPD-005', targetValue: 6, currentValue: 3.93 });
  });
});

describe('STRAT-005 on the Meridian strategy page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

  it('shows "Gross margin 72.1% of 72.0%" for the Glow Pure margin goal in the Quarterly review', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Quarterly review');
    const title = screen.getByText(goalOn('Hold Glow Pure India gross margin').title);
    const row = title.parentElement as HTMLElement;
    expect(within(row).getByText(/^Gross margin 72\.1% of 72\.0% ·/)).toBeInTheDocument();
    const sparkle = screen.getByText(goalOn('Bring Sparkle Dish UK trade spend').title).parentElement as HTMLElement;
    expect(within(sparkle).getByText(/^Trade spend 22\.6% of gross sales, target 20\.0% ·/)).toBeInTheDocument();
    expect(screen.queryByText(/Win rate|Trial rate:|Subscription churn|Brand consideration/)).toBeNull();
  });

  it('offers Gross margin % and Trade spend % of gross sales in the New goal metric list, and no pipeline measure', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    openTab('Goals');
    fireEvent.click(screen.getByRole('button', { name: /New goal/ }));
    const options = within(screen.getByRole('listbox', { name: 'Metrics' }))
      .getAllByRole('option')
      .map((o) => o.querySelector('span')?.textContent);
    expect(options).toContain('Gross margin %');
    expect(options).toContain('Trade spend % of gross sales');
    for (const name of PIPELINE) expect(options, name).not.toContain(name);
    expect(options).toEqual(edb.kpiDefinitions.map((k) => k.name));
  });
});
