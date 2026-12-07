/**
 * Meridian (CPG) P1/P2 decisions round, KPI batch (decided 1 Dec):
 *  - STRAT-004: "Brand health index" joins the CPG KPI dictionary, and the VP of Brand owns
 *    "Lift the brand health index to 46.0 by Q2 2027" on it, under a Brand health focus area.
 *  - SCORE-001: the Scorecard adds "Net sales vs budget" and "Value share %"; distribution
 *    gain, promo ROI and sell-in value stay out.
 *  - PERF-003: media ROAS for the digital roles and the Store Manager's five measures, as
 *    illustrative seed KPIs; the Store Manager reads them with no attribution or cost table.
 *  - PLAN-008: the store measures are kept for the store the store roles answer for.
 *  - CAMP-007: a Sparkle Dish India strategy, so CMP-001 serves "Multi-buy reduction in
 *    India modern trade".
 *  - SCORE-005 and CAMP-004: the campaign KPI picker offers only the Scorecard dictionary's
 *    measures.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { goalReading } from '@/components/strategy/goalShared';
import { campaignKpiMeasures, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { focusAreasForBrands } from '@/data/enterprise/planning';
import { brandHealthTileView, getBrandHealthSeed } from '@/data/enterprise/guardrailsHealth';
import { columnsFor, cellFor, CURRENT_PERIOD_ID, factsInView, getScorecardSeed, scorecardAccess } from '@/data/enterprise/scorecard';
import { storeIdsOf } from '@/data/enterprise/stores';
import { getPackDB } from '@/data/seed';
import { kpiStatusRows } from '@/data/selectors/kpiStatus';
import type { Stakeholder } from '@/data/types';
import { campaignKpiOptions } from '@/lib/campaignForm';
import type { AppRole } from '@/lib/rbac';
import CampaignList from '@/pages/CampaignList';
import PerformancePage from '@/pages/PerformancePage';
import ScorecardPage from '@/pages/ScorecardPage';
import StrategyPage from '@/pages/StrategyPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const byName = (name: string): Stakeholder => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const vpBrand = byName('VP of Brand, Meridian');
const vpDigital = byName('VP of Digital Marketing, Meridian');
const storeManager = people.find((p) => p.role === 'Store Manager') as Stakeholder;
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';
const dictionaryNames = edb.kpiDefinitions.map((k) => k.name);
const kpi = (id: string) => db.kpis.find((k) => k.id === id)!;

const STORE_MEASURES = ['Store sales vs target', 'Promotion compliance', 'Out-of-stock rate', 'Sampling contacts', 'Display compliance'];

describe('STRAT-004: the brand health index and the VP of Brand goal', () => {
  const goal = edb.goals.find((g) => g.title === 'Lift the brand health index to 46.0 by Q2 2027');

  it('lists "Brand health index" in the CPG KPI dictionary, read in index points', () => {
    const def = edb.kpiDefinitions.find((k) => k.name === 'Brand health index');
    expect(def?.id).toBe('KPD-015');
    expect(def?.format).toBe('index');
  });

  it('gives the VP of Brand the goal on that measure, under the Brand health focus area, with KPI-006\'s 46.0 target', () => {
    expect(goal).toBeDefined();
    expect(goal?.ownerStakeholderId).toBe(vpBrand.id);
    expect(goal?.kpiId).toBe('KPD-015');
    expect(goal?.status).toBe('Active');
    expect(goal?.targetValue).toBe(kpi('KPI-006').target);
    expect(edb.focusAreas.find((f) => f.id === goal?.focusAreaId)?.name).toBe('Brand health');
  });

  it('reads the tracker\'s latest figure, the one the Scorecard tile shows', () => {
    const health = getBrandHealthSeed(PACK);
    const tile = brandHealthTileView(health.studies, health.weights[0], undefined, { target: 46 });
    expect(goal?.currentValue.toFixed(1)).toBe(tile.valueText);
    const def = edb.kpiDefinitions.find((k) => k.id === goal?.kpiId);
    expect(goalReading(goal!, def)).toBe('Brand health index: 43.0 of 46.0');
  });

  it('keeps the company focus area out of brand requests and campaign defaults', () => {
    const brandHealth = edb.focusAreas.find((f) => f.name === 'Brand health')!;
    expect(focusAreasForBrands(edb.focusAreas, [SPARKLE]).map((f) => f.id)).not.toContain(brandHealth.id);
    expect(getExecutionSeed(PACK).records.filter((r) => r.focusAreaId === brandHealth.id)).toEqual([]);
  });

  it('keeps the strategy goals and their ids: GOL-001 to GOL-012 sit under the six strategies', () => {
    expect(edb.goals.filter((g) => g.ownerStakeholderId === vpBrand.id).map((g) => g.title)).toContain(goal?.title);
    expect(edb.goals.find((g) => g.id === 'GOL-008')?.title).toBe('Grow repeat purchase among salon-quality hair shoppers');
  });
});

describe('SCORE-001: net sales against budget and value share on the Scorecard', () => {
  const seed = getScorecardSeed(PACK);
  const access = scorecardAccess('Executive', db);
  const ctx = { facts: factsInView([...seed.facts, ...seed.judgements], access, {}), dictionary: seed.dictionary, tests: [], refreshLog: seed.refreshLog, edb, access };
  const names = columnsFor(ctx).map((k) => k.name);

  it('adds the two measures with values, and leaves distribution gain, promo ROI and sell-in value out', () => {
    expect(names).toEqual(expect.arrayContaining(['Net sales vs budget', 'Value share %']));
    for (const gone of ['Distribution gain', 'Promo ROI', 'Sell-in value']) expect(names.some((n) => n.startsWith(gone))).toBe(false);
    for (const kpiId of ['KPD-013', 'KPD-014']) {
      expect(cellFor(ctx, { kpiId, dimension: 'brand', rowKey: SPARKLE, periodId: CURRENT_PERIOD_ID }).value).not.toBeNull();
    }
  });
});

describe('PERF-003 and PLAN-008: the illustrative digital and store measures', () => {
  it('adds media ROAS for the digital roles and five store measures for the store roles, each marked illustrative', () => {
    const roas = db.kpis.find((k) => k.name === 'Media ROAS');
    expect(roas?.focusRoles).toEqual(['VP of Digital Marketing', 'Performance Marketing Analyst']);
    expect(roas?.illustrative).toBe(true);
    const store = db.kpis.filter((k) => k.focusRoles?.includes('Store Manager'));
    expect(store.map((k) => k.name)).toEqual(STORE_MEASURES);
    for (const k of store) {
      expect(k.illustrative, k.name).toBe(true);
      expect(k.focusRoles, k.name).toContain('Store Marketing Manager');
    }
  });

  it('keeps the store measures for the Store Manager\'s own store, and each has a result', () => {
    const stores = storeIdsOf(storeManager, null, PACK);
    expect(stores).toEqual(['RT-IN-001']);
    const rows = kpiStatusRows(db, db.campaigns).filter((r) => STORE_MEASURES.includes(r.kpi.name));
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.kpi.storeId).toBe('RT-IN-001');
      expect(row.attainment, row.kpi.name).not.toBeNull();
    }
  });

  it('averages media ROAS as a multiple rather than adding it up', () => {
    const row = kpiStatusRows(db, db.campaigns).find((r) => r.kpi.id === 'KPI-015');
    expect(row?.attainment?.actual).toBeCloseTo(3.18, 2);
  });
});

describe('CAMP-007: CMP-001 serves the Sparkle Dish India focus area', () => {
  it('links CMP-001 to the India strategy and its focus area, with an India goal', () => {
    expect(db.campaigns.find((c) => c.id === 'CMP-001')?.strategyId).toBe('STR-006');
    const record = getExecutionSeed(PACK).records.find((r) => r.id === 'CMP-001');
    const focus = edb.focusAreas.find((f) => f.id === record?.focusAreaId);
    expect(focus?.name).toBe('Multi-buy reduction in India modern trade');
    expect(focus?.planBrandId).toBe(SPARKLE);
    expect(focus?.planRegionId).toBe('REG-IN');
    const goal = edb.goals.find((g) => g.id === record?.goalId);
    expect(goal?.focusAreaId).toBe(focus?.id);
    expect(goal?.title).toBe('Bring Sparkle Dish India trade spend to 20.0% of gross sales');
  });

  it('measures the India strategy by trade spend from the Finance tab, 20.5% against 20.0%', () => {
    const def = edb.kpiDefinitions.find((k) => k.id === 'KPD-012');
    const goal = edb.goals.find((g) => g.title === 'Bring Sparkle Dish India trade spend to 20.0% of gross sales');
    expect(goalReading(goal!, def)).toBe('Trade spend 20.5% of gross sales, target 20.0%');
  });
});

describe('SCORE-005 and CAMP-004: the campaign KPI picker reads the Scorecard dictionary', () => {
  it('offers each brand only seed KPIs that report a dictionary measure, named with it', () => {
    for (const brand of db.brands) {
      const measures = campaignKpiMeasures(brand.id, edb, PACK);
      const options = campaignKpiOptions(db.kpis, brand.id, db.campaigns, db.strategies, [], measures);
      for (const option of options) expect(dictionaryNames, `${brand.name} ${option.name}`).toContain(measures?.get(option.id));
      const names = options.map((o) => o.name);
      for (const outside of ['Share of voice', 'Consent coverage', 'Media ROAS', 'Multi-buy uplift, India', 'Zero added sugar page views']) {
        expect(names, brand.name).not.toContain(outside);
      }
    }
  });

  it('offers Silk Hair its trial and repeat purchase KPIs and the brand health index, nothing of another brand', () => {
    const options = campaignKpiOptions(db.kpis, SILK, db.campaigns, db.strategies, [], campaignKpiMeasures(SILK, edb, PACK));
    expect(options.map((o) => o.name)).toEqual(['Trial rate', 'Repeat purchase rate', 'Brand health index']);
  });
});

describe('on the Meridian pages', () => {
  const signInAs = (who: Stakeholder, role: AppRole = who.role as AppRole) => {
    localStorage.setItem('marcomm-user', who.id);
    return role;
  };
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('PERF-003: the VP of Digital Marketing opens on five KPIs, Media ROAS among them and marked illustrative', async () => {
    mountPage(PerformancePage, '/performance', signInAs(vpDigital));
    const toggle = await screen.findByRole('button', { name: 'Show all KPIs' }, { timeout: 5_000 });
    expect(toggle.closest('p')?.textContent).toMatch(/^Showing 5 of 5 KPIs for your role, of \d+ in scope\./);
    const roas = screen.getByRole('button', { name: 'Open Media ROAS' }).closest('tr') as HTMLElement;
    expect(roas).toHaveTextContent('Illustrative');
    expect(roas).toHaveTextContent('3.2x');
    /* The control for the Store Manager check below: other roles keep attribution and the cost table. */
    expect(screen.getByRole('heading', { name: 'Attribution' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Cost per purchase' })).toBeInTheDocument();
  });

  it('PERF-003: the Store Manager sees the five store measures under the store scope line, no attribution and no cost table', async () => {
    mountPage(PerformancePage, '/performance', signInAs(storeManager));
    const toggle = await screen.findByRole('button', { name: 'Show all KPIs' }, { timeout: 5_000 });
    expect(toggle.closest('p')?.textContent).toMatch(/^Showing 5 of 5 KPIs for your role/);
    for (const name of STORE_MEASURES) expect(screen.getByRole('button', { name: `Open ${name}` })).toBeInTheDocument();
    expect(screen.getByText(/Scope: .*Bazaar Square/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Attribution' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /First touch/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Cost per purchase' })).not.toBeInTheDocument();
  });

  it('SCORE-001: as Chief Executive the Scorecard has Net sales vs budget and Value share % columns', async () => {
    mountPage(ScorecardPage, '/scorecard', 'Executive');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Scorecard' })).toBeInTheDocument(), { timeout: 30_000 });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(headers.some((h) => h.includes('Net sales vs budget'))).toBe(true);
    expect(headers.some((h) => h.includes('Value share %'))).toBe(true);
    expect(headers.some((h) => /Distribution gain|Promo ROI|Sell-in value/.test(h))).toBe(false);
  });

  it('STRAT-004: the Goals tab lists the VP of Brand\'s brand health goal', () => {
    mountPage(StrategyPage, '/strategy', 'CMO');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Goals' }), { button: 0 });
    expect(screen.getByRole('button', { name: 'Open Lift the brand health index to 46.0 by Q2 2027' })).toBeInTheDocument();
  });

  it('SCORE-005: as Brand Manager, Home Care, New campaign offers only dictionary measures, no "another brand"', () => {
    mountPage(CampaignList, '/campaigns', signInAs(byName('Brand Manager, Home Care'), 'Brand Manager'));
    fireEvent.click(screen.getByRole('button', { name: /New campaign/ }));
    const dialog = screen.getByRole('dialog');
    const labels = within(dialog).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent ?? '').filter((t) => t.includes(' · '));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const measure = label.split(' · ').at(-1) as string;
      expect(dictionaryNames, label).toContain(measure);
      expect(label).not.toMatch(/another brand/);
    }
    expect(labels).toContain('Sparkle Dish India trade intensity · Trade spend % of gross sales');
  });
});
