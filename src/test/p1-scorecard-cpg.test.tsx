/**
 * Meridian (CPG) fix list, Scorecard batch: SCORE-001, SCORE-004, SCORE-006, SCORE-007 and
 * SCORE-008. Each check is proved on the data and, where it is about what a role sees, on
 * the mounted page.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { brandHealthTileView, getBrandHealthSeed, indexHistory } from '@/data/enterprise/guardrailsHealth';
import {
  SCORECARD_COLLECTIONS,
  canAuthorTiles,
  canCompareBrands,
  cellFor,
  columnsFor,
  CURRENT_PERIOD_ID,
  decideTilePublish,
  dictionaryInScope,
  currentKpis,
  factsInView,
  getScorecardSeed,
  refreshFeeds,
  requestTilePublish,
  scorecardAccess,
  staleFeedsFor,
  type ScorecardContext,
  type ScorecardTile,
} from '@/data/enterprise/scorecard';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import ScorecardPage from '@/pages/ScorecardPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const db = getPackDB('cpg');
const edb = getEnterpriseDB('cpg');
const seed = getScorecardSeed('cpg');
const people = routablePeople('cpg');
const personOf = (pred: (p: (typeof people)[number]) => boolean) => people.find(pred) as (typeof people)[number];
const cmo = personOf((p) => p.role === 'CMO');
const headOfBrand = personOf((p) => p.name.startsWith('Head of Brand'));
const analyst = personOf((p) => p.role === 'Performance Marketing Analyst');
const SILK_HAIR = 'BRD-005';
const SPARKLE_DISH = 'BRD-001';

function contextFor(role: AppRole, brandId?: string): ScorecardContext {
  const access = scorecardAccess(role, db);
  return {
    facts: factsInView([...seed.facts, ...seed.judgements], access, brandId ? { brandId } : {}),
    dictionary: seed.dictionary,
    tests: [],
    refreshLog: seed.refreshLog,
    edb,
    access,
  };
}

const JUDGEMENT_TILE: ScorecardTile = {
  id: 'SCT-901',
  title: 'Sparkle Dish consideration for the board',
  kpiId: 'KPD-009',
  brandId: SPARKLE_DISH,
  unit: 'individual',
  figureKind: 'manual',
  manualValue: 44,
  manualLabel: 'Judgement',
  manualRationale: 'Tracker wave delayed; the agency read of the October panel',
  status: 'Draft',
};
const COMPUTED_TILE: ScorecardTile = {
  ...JUDGEMENT_TILE,
  id: 'SCT-902',
  title: 'Sparkle Dish repeat purchase for the board',
  kpiId: 'KPD-006',
  figureKind: 'computed',
  manualValue: null,
  manualLabel: null,
  manualRationale: '',
};

describe('SCORE-001: no sales-pipeline KPIs or CRM source on Meridian', () => {
  const ctx = contextFor('Executive');
  const names = columnsFor(ctx).map((k) => k.name);

  it('the CEO\'s columns have no pipeline, deal, win-rate or sales-cycle measure, and carry the P&L measures', () => {
    for (const gone of ['Pipeline created', 'Average deal value', 'Win rate', 'Sales cycle']) expect(names).not.toContain(gone);
    expect(names).toEqual(expect.arrayContaining(['Gross margin %', 'Trade spend % of gross sales']));
  });

  it('the P&L measures show values, and no feed or banner names the CRM', () => {
    for (const kpiId of ['KPD-011', 'KPD-012']) {
      const cell = cellFor(ctx, { kpiId, dimension: 'brand', rowKey: SPARKLE_DISH, periodId: CURRENT_PERIOD_ID });
      expect(cell.value).not.toBeNull();
    }
    expect(refreshFeeds(seed.dictionary).map((f) => f.source).join(' ')).not.toMatch(/CRM/);
    expect(staleFeedsFor(columnsFor(ctx), seed.dictionary, seed.refreshLog).map((s) => s.feed.source).join(' ')).not.toMatch(/CRM/);
  });

  it('the P&L feed is labelled Finance, not Pipeline', () => {
    expect(refreshFeeds(seed.dictionary).find((f) => f.source.startsWith('Finance P&L'))?.kind).toBe('Finance');
  });
});

describe('SCORE-004: Brand comparison only for a view holding two brands', () => {
  it('needs two brands in view, and never for an agency', () => {
    expect(canCompareBrands(contextFor('CMO'))).toBe(true);
    expect(canCompareBrands(contextFor('CMO', SPARKLE_DISH))).toBe(false);
    expect(canCompareBrands({ ...contextFor('CMO'), access: { ...contextFor('CMO').access, kind: 'agency' } })).toBe(false);
  });
});

describe('SCORE-006: brand health index has a target and a change against Q2 2026', () => {
  const health = getBrandHealthSeed('cpg');
  const target = db.kpis.find((k) => k.metricKey === 'brand_health_index')?.target ?? null;
  const view = brandHealthTileView(health.studies, health.weights[0], undefined, { target });
  const history = indexHistory(health.studies, health.weights[0]);

  it('reads the company target 46.0 and rates the figure against it', () => {
    expect(target).toBe(46);
    expect(view.valueText).toBe('43.0');
    expect(view.targetText).toBe('46.0');
    expect(view.status).toBe('At risk');
  });

  it('states the change against the quarter before in points', () => {
    expect(history.at(-2)?.period).toBe('Q2 2026');
    const delta = (history.at(-1)?.value ?? 0) - (history.at(-2)?.value ?? 0);
    expect(view.trend?.text).toMatch(/^−?\+?\d+\.\d pts vs Q2 2026/);
    expect(view.trend?.text).toContain(`${Math.abs(delta).toFixed(1)} pts vs Q2 2026`);
  });
});

describe('SCORE-007: subscription churn only for a brand with a subscription offer', () => {
  it('Sparkle Dish keeps it, Silk Hair does not', () => {
    expect(kpisForBrand(SPARKLE_DISH, edb).map((k) => k.name)).toContain('Subscription churn');
    expect(kpisForBrand(SILK_HAIR, edb).map((k) => k.name)).not.toContain('Subscription churn');
    expect(kpisForBrand(SILK_HAIR, edb).map((k) => k.name)).toContain('Repeat purchase rate');
  });

  it('a Silk Hair scorecard has no subscription churn column, and the tile picker does not offer it', () => {
    expect(columnsFor(contextFor('CMO', SILK_HAIR)).map((k) => k.name)).not.toContain('Subscription churn');
    expect(dictionaryInScope(currentKpis(seed.dictionary), SILK_HAIR, edb).map((k) => k.name)).not.toContain('Subscription churn');
    const cell = cellFor(contextFor('CMO'), { kpiId: 'KPD-007', dimension: 'brand', rowKey: SILK_HAIR, periodId: CURRENT_PERIOD_ID });
    expect(cell.value).toBeNull();
  });
});

describe('SCORE-008: a Judgement tile reaches the board only through the CMO', () => {
  const ctx = contextFor('CMO');
  const asHead = { id: headOfBrand.id, name: headOfBrand.name, role: 'Brand Manager' as AppRole };
  const asCmo = { id: cmo.id, name: cmo.name, role: 'CMO' as AppRole };

  it('the Platform Admin authors no tiles', () => {
    expect(canAuthorTiles('Platform Admin')).toBe(false);
  });

  it('publishing a Judgement tile asks the CMO and waits', () => {
    const result = requestTilePublish(JUDGEMENT_TILE, ctx, asHead, people);
    expect(result.ok).toBe(true);
    if (result.ok === false) return;
    expect(result.pending).toBe(true);
    expect(result.patch).toMatchObject({ status: 'Awaiting approval', requestedBy: headOfBrand.name });
    expect(result.patch.publishedAt).toBeUndefined();
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0].recipientStakeholderId).toBe(cmo.id);
    expect(result.notices[0].message).toBe(
      `${headOfBrand.name} asks to publish the tile 'Sparkle Dish consideration for the board' with a Judgement figure (44.0%): Tracker wave delayed; the agency read of the October panel.`,
    );
  });

  it('a computed tile publishes and tells the CMO and the Performance Marketing Analyst', () => {
    const result = requestTilePublish(COMPUTED_TILE, ctx, asHead, people);
    if (result.ok === false) throw new Error(result.blockers[0].message);
    expect(result.pending).toBe(false);
    expect(result.patch.status).toBe('Published');
    expect(result.notices.map((n) => n.recipientStakeholderId).sort()).toEqual([cmo.id, analyst.id].sort());
    expect(result.notices[0].message).toBe(`${headOfBrand.name} published the tile 'Sparkle Dish repeat purchase for the board' on Oct 31, 2026.`);
  });

  it('the CMO approves it onto the board, or declines it with a reason', () => {
    const asked = requestTilePublish(JUDGEMENT_TILE, ctx, asHead, people);
    if (asked.ok === false) throw new Error('not asked');
    const waiting = { ...JUDGEMENT_TILE, ...asked.patch } as ScorecardTile;
    expect(decideTilePublish(waiting, 'approve', ctx, asHead, '').ok).toBe(false);
    const approved = decideTilePublish(waiting, 'approve', ctx, asCmo, '');
    if (approved.ok === false) throw new Error(approved.error);
    expect(approved.patch).toMatchObject({ status: 'Published', publishedBy: headOfBrand.name, approvedBy: cmo.name, publishedLabel: 'Judgement' });
    expect(approved.notices[0].recipientStakeholderId).toBe(headOfBrand.id);
    expect(decideTilePublish(waiting, 'decline', ctx, asCmo, ' ')).toEqual({ ok: false, error: 'Give the reason for declining.' });
    const declined = decideTilePublish(waiting, 'decline', ctx, asCmo, 'Wait for the tracker wave');
    if (declined.ok === false) throw new Error(declined.error);
    expect(declined.patch).toMatchObject({ status: 'Draft', declinedNote: 'Wait for the tracker wave' });
  });
});

describe('Scorecard page on Meridian', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const drawn = () => waitFor(() => expect(screen.getByRole('heading', { name: 'Scorecard' })).toBeInTheDocument(), { timeout: 30_000 });

  it('SCORE-001: as Chief Executive no pipeline column and no CRM banner', async () => {
    mountPage(ScorecardPage, '/scorecard', 'Executive');
    await drawn();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    for (const gone of ['Pipeline created', 'Average deal value', 'Win rate', 'Sales cycle']) {
      expect(headers.some((h) => h.includes(gone))).toBe(false);
    }
    expect(headers.some((h) => h.includes('Gross margin %'))).toBe(true);
    expect(screen.queryByText(/CRM opportunities/)).not.toBeInTheDocument();
  });

  it('SCORE-004: the CMO has Brand comparison; a one-brand view does not', async () => {
    mountPage(ScorecardPage, '/scorecard', 'CMO');
    await drawn();
    expect(screen.getByRole('tab', { name: 'Brand comparison' })).toBeInTheDocument();
    cleanup();
    /* Testing report R19 seats Brightwash beside Sparkle Dish on the Home Care Brand Manager,
       so the one-brand view is the Beauty & Personal Care Brand Manager's (Silk Hair). */
    const oneBrand = personOf((p) => p.name === 'Brand Manager, Beauty & Personal Care');
    localStorage.setItem('marcomm-user', oneBrand.id);
    mountPage(ScorecardPage, '/scorecard?tab=compare', 'Brand Manager');
    await drawn();
    expect(screen.queryByRole('tab', { name: 'Brand comparison' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Scorecard' })).toHaveAttribute('aria-selected', 'true');
  });

  it('SCORE-006: the brand health tile shows its target and the change against Q2 2026', async () => {
    mountPage(ScorecardPage, '/scorecard', 'CMO');
    await drawn();
    const tile = screen.getAllByTestId('governed-tile').find((t) => t.textContent?.includes('Brand health index')) as HTMLElement;
    expect(tile).toHaveTextContent('target 46.0');
    expect(tile).toHaveTextContent(/pts vs Q2 2026/);
  });

  it('SCORE-008: as Head of Brand a Judgement tile reads "Awaiting CMO approval" and the CMO is asked', async () => {
    storeRows(SCORECARD_COLLECTIONS.tiles, [...seed.tiles, JUDGEMENT_TILE]);
    localStorage.setItem('marcomm-user', headOfBrand.id);
    mountPage(ScorecardPage, '/scorecard?tab=tiles', 'Brand Manager');
    await drawn();
    fireEvent.click(await screen.findByRole('button', { name: `Publish ${JUDGEMENT_TILE.title}` }));
    await waitFor(() => expect(screen.getByTestId(`awaiting-${JUDGEMENT_TILE.id}`)).toHaveTextContent('Awaiting CMO approval'));
    expect(storedRows<ScorecardTile>(SCORECARD_COLLECTIONS.tiles).find((t) => t.id === JUDGEMENT_TILE.id)?.status).toBe('Awaiting approval');
    const asks = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-SCT-ASK-'));
    expect(asks.map((n) => n.recipientStakeholderId)).toEqual([cmo.id]);
    expect(asks[0].message).toContain(`asks to publish the tile '${JUDGEMENT_TILE.title}' with a Judgement figure`);
  });

  it('SCORE-008: the CMO approves the waiting tile from the Tiles tab', async () => {
    const waiting: ScorecardTile = { ...JUDGEMENT_TILE, status: 'Awaiting approval', requestedBy: headOfBrand.name, requestedById: headOfBrand.id, requestedAt: '2026-10-31T09:00:00Z' };
    storeRows(SCORECARD_COLLECTIONS.tiles, [...seed.tiles, waiting]);
    mountPage(ScorecardPage, '/scorecard?tab=tiles', 'CMO');
    await drawn();
    const card = await screen.findByTestId(`awaiting-${waiting.id}`);
    fireEvent.click(within(card).getByRole('button', { name: `Approve ${waiting.title}` }));
    await waitFor(() =>
      expect(storedRows<ScorecardTile>(SCORECARD_COLLECTIONS.tiles).find((t) => t.id === waiting.id)).toMatchObject({ status: 'Published', approvedBy: cmo.name }),
    );
    expect(await screen.findByText(new RegExp(`approved by ${cmo.name}`))).toBeInTheDocument();
  });
});
