/**
 * M3.1 Market and Competitive Intelligence: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block or
 * a behaviour someone would watch happen.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed, isStale, type SourceEntry } from '@/data/enterprise/brandMarket';
import { getListeningSeed, publishSummary, type PublishedSummary } from '@/data/enterprise/listening';
import {
  FINANCE_ROLE,
  LISTENING_SUMMARY_CYCLE_DAYS,
  LOCKED_MESSAGE,
  MARKET_ANALYST_ROLE,
  MARKET_COLLECTIONS,
  PESTEL_FACTORS,
  PRODUCT_MARKETING_ROLE,
  STRATEGY_LEAD_ROLE,
  SWOT_QUADRANTS,
  analysisFreshness,
  applyDriverValues,
  approveProposal,
  approveSizing,
  assertMarketLinks,
  canApproveSizing,
  canDecideProposal,
  canEditCompetitor,
  canEditMarket,
  canReopenSizing,
  canReviewSizing,
  categoriesInScope,
  competitorInScope,
  daysBefore,
  driversOf,
  emptyAnalysisDraft,
  emptyProposalDraft,
  entryFromDraft,
  entryInRegion,
  executiveTiles,
  feedReviewPatch,
  figureInScope,
  figureLogRows,
  figurePatchFromSizing,
  freshnessTile,
  getMarketSeed,
  isEntryStale,
  isFeedItemHighlighted,
  isRefinable,
  isSizingLocked,
  lensForBrands,
  lensOfModel,
  methodVariancePct,
  rejectProposal,
  reopenSizing,
  saveDrivers,
  segmentInScope,
  simulatedFeedItem,
  sizingOutputs,
  sourceById,
  sourceLogPath,
  sourceLogRows,
  submitSizing,
  tileFreshness,
  validateAnalysisDraft,
  validateCompetitorDraft,
  validateDecision,
  validateDriverValues,
  validateProposalDraft,
  draftFromProfile,
  type AnalysisEntry,
  type CompetitorFeedItem,
  type FigureProposal,
  type MarketFigure,
  type MarketSeed,
  type SizingModel,
} from '@/data/enterprise/market';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { fmtDate } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import type { DemoPackId } from '@/lib/demoPack';
import { MarketControls } from '@/components/admin/DemoControls';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import { useCollection, useAuditRecords } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const PACKS: DemoPackId[] = ['default', 'renewable', 'cloud', 'lifesciences'];

const allSources = (seed: MarketSeed, pack: DemoPackId): SourceEntry[] => [
  ...getBrandMarketSeed(pack).sources,
  ...seed.feedSources,
];

const tilesFor = (seed: MarketSeed, pack: DemoPackId) =>
  executiveTiles({
    categories: seed.categories,
    figures: seed.figures,
    sources: allSources(seed, pack),
    feed: seed.feed,
    entries: seed.analysis,
    personas: getPackDB(pack).customerPersonas,
  });

const logRowsFor = (seed: MarketSeed, pack: DemoPackId) =>
  figureLogRows({
    figures: seed.figures,
    models: seed.sizingModels,
    profiles: seed.competitors,
    competitors: getPackDB(pack).competitors,
    categories: seed.categories,
    sources: allSources(seed, pack),
  });

describe.each(PACKS)('M3.1 seed on %s', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getMarketSeed(pack);
  const sources = allSources(seed, pack);

  it('keeps every link real', () => {
    expect(assertMarketLinks(seed, db, sources)).toEqual([]);
  });

  it('memoises per pack', () => {
    expect(getMarketSeed(pack)).toBe(seed);
  });

  it('holds figures per category and shares them across the brands in it', () => {
    expect(seed.categories).toHaveLength(db.marketSizings.length);
    expect(seed.categories.some((c) => c.brandIds.length >= 2)).toBe(true);
    const shared = seed.categories.find((c) => c.brandIds.length >= 2);
    const size = seed.figures.find((f) => f.categoryId === shared?.id && f.kind === 'Market size') as MarketFigure;
    for (const brandId of shared?.brandIds ?? []) {
      expect(figureInScope(size, { brandId }, seed.categories)).toBe(true);
    }
  });

  it('reads B2B as industry and analyst, B2C as category and consumer, from the brand', () => {
    for (const brand of db.brands) {
      const lens = lensForBrands([brand.id], edb);
      const model = businessModelOf(brand.id, edb);
      expect(lens.model).toBe(model);
      if (model === 'B2B') expect(lens.title).toMatch(/industry and analyst/i);
      if (model === 'B2C') expect(lens.title).toMatch(/category and consumer/i);
    }
  });

  it('FR-3.1.01: seeds all ten factors for each segment, and a stale entry counts in the KPI', () => {
    for (const segment of getBrandMarketSeed(pack).targetSegments) {
      const factors = seed.analysis.filter((e) => e.segmentId === segment.id).map((e) => e.factor);
      expect(factors).toEqual(expect.arrayContaining([...PESTEL_FACTORS, ...SWOT_QUADRANTS]));
    }
    expect(seed.analysis.every((e) => e.sourceId && e.date && e.confidence)).toBe(true);
    const stale = seed.analysis.filter((e) => isEntryStale(e, sources));
    expect(stale.length).toBeGreaterThan(0);
    const kpi = analysisFreshness(seed.analysis, sources);
    expect(kpi.stale).toBe(stale.length);
    expect(kpi.fresh + kpi.stale).toBe(seed.analysis.length);
  });

  it('FR-3.1.02: starts from the seeded sizing, with one locked, one in review and a draft', () => {
    for (const model of seed.sizingModels) {
      const original = db.marketSizings.find((s) => s.id === model.id);
      const outputs = sizingOutputs(driversOf(model, model.headlineMethod), model.headlineMethod);
      expect(Math.abs(outputs.tam / (original?.tam ?? 1) - 1)).toBeLessThan(0.005);
      expect(Math.abs(outputs.sam / (original?.sam ?? 1) - 1)).toBeLessThan(0.005);
      expect(Math.abs(outputs.som / (original?.som ?? 1) - 1)).toBeLessThan(0.005);
      expect(model.context.map((c) => c.text)).toEqual(original?.assumptions);
      for (const driver of [...model.topDown, ...model.bottomUp]) {
        expect(sourceById(sources, driver.sourceId)).toBeDefined();
        expect(driver.reviewedOn <= TODAY).toBe(true);
      }
      expect(Math.abs(methodVariancePct(model) ?? 0)).toBeLessThan(15);
    }
    const statuses = seed.sizingModels.map((m) => m.status);
    expect(statuses).toEqual(expect.arrayContaining(['Approved', 'In review', 'Draft']));
    expect(seed.sizingModels.find((m) => m.status === 'Approved')?.summary).not.toBeNull();
  });

  it('FR-3.1.03: every profile has its four areas, and the feed has both review states', () => {
    expect(seed.competitors).toHaveLength(db.competitors.length);
    for (const profile of seed.competitors) {
      expect(profile.pricing).toBeTruthy();
      expect(profile.messaging).toBeTruthy();
      expect(Array.isArray(profile.launches)).toBe(true);
      expect(profile.sharePct).toBeGreaterThan(0);
    }
    expect(seed.feed.some(isFeedItemHighlighted)).toBe(true);
    expect(seed.feed.some((i) => i.reviewed)).toBe(true);
    expect(seed.feed.every((i) => i.simulated && ['Klue', 'Crayon'].includes(i.provider))).toBe(true);
  });

  it('FR-3.1.04: the log flags the one figure with no source and lists the listening summaries', () => {
    const rows = logRowsFor(seed, pack);
    const flagged = rows.filter((r) => r.flagged);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].sourceId).toBe('');
    expect(rows[0].flagged).toBe(true);
    const summaries = getListeningSeed(pack).publishedSummaries;
    const log = sourceLogRows({
      sources: getBrandMarketSeed(pack).sources,
      feedSources: seed.feedSources,
      summaries,
      figureRows: rows,
    });
    expect(log.some((r) => r.stale)).toBe(true);
    for (const summary of summaries) {
      const row = log.find((r) => r.id === summary.id);
      expect(row).toMatchObject({ date: summary.publishedDate, origin: 'Listening summary', refreshCycleDays: LISTENING_SUMMARY_CYCLE_DAYS });
    }
    expect(log.every((r) => db.stakeholders.some((s) => s.id === r.ownerStakeholderId))).toBe(true);
  });

  it('FR-3.1.05: each tile links to its source entry, and a tile on an old source is stale', () => {
    const tiles = tilesFor(seed, pack);
    expect(tiles.map((t) => t.view.name)).toEqual(
      expect.arrayContaining(['Market size', 'Market growth', 'Share of voice', 'Competitor moves', 'Analysis freshness']),
    );
    const figureTiles = tiles.filter((t) => t.link.includes('source='));
    for (const tile of figureTiles) {
      const source = sourceById(sources, new URLSearchParams(tile.link.split('?')[1]).get('source') ?? '') as SourceEntry;
      expect(tile.view.stale).toBe(isStale(source));
      expect(tile.freshness).toBe(isStale(source) ? 'Stale' : 'Fresh');
    }
    expect(figureTiles.some((t) => t.freshness === 'Stale')).toBe(true);
    for (const tile of tiles) {
      expect(tile.view.definition).toBeTruthy();
      expect(tile.view.unitLabel).toBeTruthy();
      expect(tile.view.periodLabel).toBeTruthy();
      expect(tile.view.sourceLabel).toBeTruthy();
    }
  });

  it('FR-3.1.06: seeds a proposal in each state, and the approved one kept its previous value', () => {
    const byStatus = (status: FigureProposal['status']) => seed.proposals.find((p) => p.status === status) as FigureProposal;
    expect(byStatus('In review').decisionReason).toBe('');
    const approved = byStatus('Approved');
    const moved = seed.figures.find((f) => f.id === approved.figureId) as MarketFigure;
    expect(moved.value).toBe(approved.proposedValue);
    expect(moved.history[0].reference).toBe(approved.id);
    expect(moved.history[0].value).not.toBe(moved.value);
    const rejected = byStatus('Rejected');
    const kept = seed.figures.find((f) => f.id === rejected.figureId) as MarketFigure;
    expect(kept.value).not.toBe(rejected.proposedValue);
    expect(kept.history).toHaveLength(0);
  });
});

describe('M3.1 rules', () => {
  const pack: DemoPackId = 'default';
  const seed = getMarketSeed(pack);
  const sources = allSources(seed, pack);
  const db = getPackDB(pack);
  const staleSource = sources.find((s) => isStale(s)) as SourceEntry;
  const freshSource = sources.find((s) => !isStale(s)) as SourceEntry;
  const draftModel = seed.sizingModels.find((m) => m.status === 'Draft') as SizingModel;
  const lockedModel = seed.sizingModels.find((m) => m.status === 'Approved') as SizingModel;
  const reviewModel = seed.sizingModels.find((m) => m.status === 'In review') as SizingModel;
  const actor = db.stakeholders[0].id;

  it('maps the spec roles to named app roles', () => {
    expect([MARKET_ANALYST_ROLE, STRATEGY_LEAD_ROLE, PRODUCT_MARKETING_ROLE, FINANCE_ROLE]).toEqual([
      'Campaign Manager', 'CMO', 'Brand Manager', 'Executive',
    ]);
    expect(canEditMarket('Campaign Manager')).toBe(true);
    expect(canEditMarket('CMO')).toBe(false);
    expect(canApproveSizing('CMO')).toBe(true);
    expect(canApproveSizing('Campaign Manager')).toBe(false);
    expect(canReviewSizing('Executive')).toBe(true);
    expect(canEditCompetitor('Brand Manager')).toBe(true);
    expect(canEditMarket('Brand Manager')).toBe(false);
    expect(canEditCompetitor('Executive')).toBe(false);
    expect(canReopenSizing('Brand Manager')).toBe(false);
  });

  describe('FR-3.1.01', () => {
    const entry = { sourceId: freshSource.id, date: TODAY };

    it('counts an entry as stale once it is older than its source cycle', () => {
      const edge = daysBefore(TODAY, freshSource.refreshCycleDays);
      const past = daysBefore(TODAY, freshSource.refreshCycleDays + 1);
      expect(isEntryStale({ ...entry, date: edge }, sources)).toBe(false);
      expect(isEntryStale({ ...entry, date: past }, sources)).toBe(true);
    });

    it('moves the KPI when a stale entry is added', () => {
      const before = analysisFreshness([entry], sources);
      expect(before).toMatchObject({ total: 1, stale: 0, freshPct: 100 });
      const after = analysisFreshness([entry, { ...entry, date: daysBefore(TODAY, 400) }], sources);
      expect(after).toMatchObject({ total: 2, stale: 1, freshPct: 50 });
      const tile = freshnessTile([{ ...seed.analysis[0], date: daysBefore(TODAY, 400) }], sources);
      expect(tile.view.valueText).toBe('0.0%');
      expect(tile.freshnessNote).toBe('1 stale of 1 entries.');
      expect(tile.view.stale).toBe(true);
    });

    it('reports an empty KPI rather than a false percentage', () => {
      expect(analysisFreshness([], sources).freshPct).toBeNull();
    });

    it('needs a finding, a source, a date and a confidence, and refuses a future date', () => {
      expect(Object.keys(validateAnalysisDraft({ ...emptyAnalysisDraft(), date: '' }))).toEqual(
        expect.arrayContaining(['text', 'sourceId', 'date', 'confidence']),
      );
      const future = { text: 'x', sourceId: freshSource.id, date: '2027-01-01', confidence: 'High', regionId: '' } as const;
      expect(validateAnalysisDraft(future).date).toMatch(/future/);
      expect(validateAnalysisDraft({ ...future, date: TODAY })).toEqual({});
    });

    it('builds an entry at the place it was added', () => {
      const made = entryFromDraft(
        { text: ' Finding ', sourceId: 'S', date: TODAY, confidence: 'Low', regionId: '' },
        { segmentId: 'TSG-001', framework: 'SWOT', factor: 'Threats' },
        actor,
      );
      expect(made).toMatchObject({ text: 'Finding', framework: 'SWOT', factor: 'Threats', authorStakeholderId: actor });
    });

    it('shows a region entry only in that region, and an all-region entry everywhere', () => {
      expect(entryInRegion({ regionId: '' }, 'REG-EMEA')).toBe(true);
      expect(entryInRegion({ regionId: 'REG-EMEA' }, 'REG-EMEA')).toBe(true);
      expect(entryInRegion({ regionId: 'REG-APAC' }, 'REG-EMEA')).toBe(false);
      expect(entryInRegion({ regionId: 'REG-APAC' })).toBe(true);
    });
  });

  describe('FR-3.1.02', () => {
    it('recomputes outputs from a changed assumption, on both methods', () => {
      const down = sizingOutputs(driversOf(draftModel, 'top-down'), 'top-down');
      const share = driversOf(draftModel, 'top-down').find((d) => d.key === 'serviceableShare')?.value ?? 0;
      const changed = applyDriverValues(driversOf(draftModel, 'top-down'), { serviceableShare: String(share * 2) });
      const after = sizingOutputs(changed, 'top-down');
      expect(after.tam).toBe(down.tam);
      expect(after.sam).toBeCloseTo(down.sam * 2, 0);
      expect(after.som).toBeCloseTo(down.som * 2, 0);
      const up = sizingOutputs(applyDriverValues(driversOf(draftModel, 'bottom-up'), { addressableUnits: '10', annualValue: '100', reachableShare: '50', winRate: '10' }), 'bottom-up');
      expect(up).toEqual({ tam: 1000, sam: 500, som: 50 });
    });

    it('keeps outputs readable while a typed value is invalid, and reports it', () => {
      const drivers = driversOf(draftModel, 'top-down');
      expect(applyDriverValues(drivers, { serviceableShare: 'abc' })).toEqual(drivers);
      expect(validateDriverValues(drivers, { serviceableShare: 'abc' }).serviceableShare).toBeTruthy();
      expect(validateDriverValues(drivers, { serviceableShare: '140' }).serviceableShare).toMatch(/100/);
    });

    it('stamps the review date only on the driver that changed', () => {
      const result = saveDrivers(draftModel, 'top-down', { obtainableShare: '9' }, {}, actor, TODAY);
      expect(result.ok).toBe(true);
      if (result.ok === false) return;
      const next = result.patch.topDown ?? [];
      expect(next.find((d) => d.key === 'obtainableShare')?.reviewedOn).toBe(TODAY);
      const before = driversOf(draftModel, 'top-down').find((d) => d.key === 'totalMarket');
      expect(next.find((d) => d.key === 'totalMarket')?.reviewedOn).toBe(before?.reviewedOn);
    });

    it('needs a fresh finance review after the numbers change', () => {
      const result = saveDrivers(reviewModel, 'top-down', { obtainableShare: '9' }, {}, actor);
      expect(reviewModel.financeReview).not.toBeNull();
      expect(result.ok === true && result.patch.financeReview).toBeNull();
    });

    it('refuses any edit to a locked summary', () => {
      expect(isSizingLocked(lockedModel)).toBe(true);
      const result = saveDrivers(lockedModel, 'top-down', { obtainableShare: '9' }, {}, actor);
      expect(result).toEqual({ ok: false, errors: { locked: LOCKED_MESSAGE } });
    });

    it('reopens only with a reason, and logs it', () => {
      expect(reopenSizing(lockedModel, '   ', actor).ok).toBe(false);
      const result = reopenSizing(lockedModel, 'New analyst wave', actor, TODAY);
      expect(result.ok).toBe(true);
      if (result.ok === false) return;
      expect(result.patch.status).toBe('Draft');
      expect(result.patch.log?.[0]).toEqual({ on: TODAY, actorStakeholderId: actor, action: 'Reopened', reason: 'New analyst wave' });
      expect(reopenSizing(draftModel, 'x', actor).ok).toBe(false);
    });

    it('approves only from review, freezing the headline outputs', () => {
      expect(approveSizing(draftModel, actor).ok).toBe(false);
      const result = approveSizing(reviewModel, actor, TODAY);
      expect(result.ok).toBe(true);
      if (result.ok === false) return;
      const outputs = sizingOutputs(driversOf(reviewModel, reviewModel.headlineMethod), reviewModel.headlineMethod);
      expect(result.patch.summary).toMatchObject({ ...outputs, approvedOn: TODAY, approvedByStakeholderId: actor });
      expect(submitSizing(reviewModel, actor).ok).toBe(false);
    });

    it('sends an approved total to the market size figure, keeping the old value', () => {
      const figure = seed.figures.find((f) => f.sizingId === reviewModel.id) as MarketFigure;
      const summary = { tam: figure.value * 2, sam: 1, som: 1, method: 'top-down', approvedByStakeholderId: actor, approvedOn: TODAY } as const;
      const patch = figurePatchFromSizing(figure, summary, reviewModel);
      expect(patch?.value).toBe(figure.value * 2);
      expect(patch?.history?.[0]).toMatchObject({ value: figure.value, reference: reviewModel.id });
      expect(figurePatchFromSizing(figure, { ...summary, tam: figure.value }, reviewModel)).toBeNull();
    });
  });

  describe('FR-3.1.03', () => {
    const item = seed.feed.find(isFeedItemHighlighted) as CompetitorFeedItem;

    it('stays highlighted until ticked, and again if unticked', () => {
      expect(isFeedItemHighlighted(item)).toBe(true);
      const ticked = { ...item, ...feedReviewPatch(true, actor, TODAY) };
      expect(isFeedItemHighlighted(ticked)).toBe(false);
      expect(ticked).toMatchObject({ reviewedByStakeholderId: actor, reviewedOn: TODAY });
      const unticked = { ...ticked, ...feedReviewPatch(false, actor, TODAY) };
      expect(isFeedItemHighlighted(unticked)).toBe(true);
      expect(unticked.reviewedOn).toBe('');
    });

    it('labels a sync as simulated and starts it unreviewed', () => {
      const made = simulatedFeedItem('Klue', db.competitors, seed.feed, TODAY);
      expect(made).toMatchObject({ provider: 'Klue', date: TODAY, reviewed: false, simulated: true });
      expect(simulatedFeedItem('Klue', [], seed.feed)).toBeNull();
    });

    it('validates a profile edit next to the field', () => {
      const draft = draftFromProfile(seed.competitors[0]);
      expect(validateCompetitorDraft(draft)).toEqual({});
      const bad = { ...draft, sharePct: '140', pricing: ' ', launchTitle: 'New', launchDate: '' };
      expect(Object.keys(validateCompetitorDraft(bad))).toEqual(expect.arrayContaining(['sharePct', 'pricing', 'launchDate']));
    });
  });

  describe('FR-3.1.04', () => {
    it('flags a figure whose source id does not resolve as well as an empty one', () => {
      const figure = { ...seed.figures[0], sourceId: 'SRC-NOPE' };
      const rows = figureLogRows({ figures: [figure], models: [], profiles: [], competitors: [], categories: [], sources });
      expect(rows[0]).toMatchObject({ flagged: true, sourceName: '' });
    });

    it('lists every kind of figure in the log', () => {
      const areas = new Set(logRowsFor(seed, pack).map((r) => r.area));
      expect([...areas].sort()).toEqual(['Competitor profiles', 'Live figures', 'Sizing model']);
    });

    it('counts how many figures rest on each source', () => {
      const rows = logRowsFor(seed, pack);
      const log = sourceLogRows({ sources, feedSources: [], summaries: [], figureRows: rows });
      const row = log.find((r) => r.id === freshSource.id);
      expect(row?.figureCount).toBe(rows.filter((r) => r.sourceId === freshSource.id).length);
    });
  });

  describe('FR-3.1.05', () => {
    it('uses the source rule for freshness', () => {
      expect(tileFreshness(staleSource)).toMatchObject({ freshness: 'Stale', stale: true });
      expect(tileFreshness(freshSource)).toMatchObject({ freshness: 'Fresh', stale: false });
      expect(tileFreshness(undefined)).toMatchObject({ freshness: 'No source', stale: false });
    });

    it('turns a tile stale when its source ages, and clears it when the source refreshes', () => {
      const growth = seed.figures.find((f) => f.kind === 'Growth' && f.sourceId === staleSource.id) as MarketFigure;
      const input = { categories: seed.categories, figures: [growth], feed: [], entries: [], personas: [] };
      expect(executiveTiles({ ...input, sources })[0].view.stale).toBe(true);
      const refreshed = sources.map((s) => (s.id === staleSource.id ? { ...s, date: TODAY } : s));
      expect(executiveTiles({ ...input, sources: refreshed })[0].view.stale).toBe(false);
    });

    it('links a tile to the source log entry', () => {
      const tile = tilesFor(seed, pack).find((t) => t.view.name === 'Share of voice');
      expect(tile?.link).toBe(sourceLogPath('SRC-003'));
    });

    it('shows a persona cut only where the data exists', () => {
      const sizes = tilesFor(seed, pack).filter((t) => t.view.name === 'Market size');
      expect(sizes[0].note).toMatch(/Cut by persona/);
      expect(sizes[1].note).toBeUndefined();
    });
  });

  describe('FR-3.1.06', () => {
    const open = seed.proposals.find((p) => p.status === 'In review') as FigureProposal;
    const figure = seed.figures.find((f) => f.id === open.figureId) as MarketFigure;

    it('replaces the live value and keeps the previous one on approval', () => {
      const result = approveProposal(open, figure, actor, 'Agreed', TODAY);
      expect(result.figure).toMatchObject({ value: open.proposedValue, sourceId: open.sourceId, date: open.date });
      expect(result.figure.history?.[0]).toMatchObject({ value: figure.value, sourceId: figure.sourceId, reference: open.id, reason: 'Agreed' });
      expect(result.proposal).toMatchObject({ status: 'Approved', decisionReason: 'Agreed', reviewerStakeholderId: actor });
    });

    it('touches only the proposal on rejection', () => {
      const patch = rejectProposal(open, actor, 'No', TODAY).proposal;
      expect(patch).toEqual({ status: 'Rejected', reviewerStakeholderId: actor, decidedOn: TODAY, decisionReason: 'No' });
      expect(Object.keys(patch)).not.toContain('value');
    });

    it('needs a reason for either decision', () => {
      expect(validateDecision('  ').reason).toBeTruthy();
      expect(validateDecision('Because')).toEqual({});
    });

    it('lets a reviewer decide, but never their own proposal or a closed one', () => {
      expect(canDecideProposal('CMO', open, actor)).toBe(true);
      expect(canDecideProposal('Campaign Manager', open, actor)).toBe(false);
      expect(canDecideProposal('Platform Admin', { ...open, proposedByStakeholderId: actor }, actor)).toBe(false);
      expect(canDecideProposal('CMO', { ...open, status: 'Rejected' }, actor)).toBe(false);
    });

    it('sends market size to the sizing model, and allows one open proposal per figure', () => {
      const size = seed.figures.find((f) => f.kind === 'Market size') as MarketFigure;
      expect(isRefinable(size)).toBe(false);
      const base = { ...emptyProposalDraft(size.id), value: '5', rationale: 'r', sourceId: freshSource.id, confidence: 'High' as const };
      expect(validateProposalDraft(base, seed.figures, seed.proposals).figureId).toMatch(/sizing model/);
      expect(validateProposalDraft({ ...base, figureId: figure.id }, seed.figures, seed.proposals).figureId).toMatch(/in review/);
    });

    it('clears the no-source flag once a sourced value is approved', () => {
      const free = seed.figures.find((f) => !f.sourceId) as MarketFigure;
      const proposal = { ...open, figureId: free.id, sourceId: freshSource.id };
      const fixed = { ...free, ...approveProposal(proposal, free, actor, 'Sourced now', TODAY).figure };
      const rows = figureLogRows({ figures: [fixed], models: [], profiles: [], competitors: [], categories: [], sources });
      expect(rows[0].flagged).toBe(false);
    });

    it('refuses a proposal with no source, so a new figure cannot arrive unsourced', () => {
      const free = seed.figures.find((f) => f.kind === 'Penetration' && !f.sourceId) as MarketFigure;
      const draft = { ...emptyProposalDraft(free.id), value: '12', rationale: 'r', confidence: 'High' as const };
      expect(validateProposalDraft(draft, seed.figures, seed.proposals).sourceId).toBeTruthy();
      expect(validateProposalDraft({ ...draft, sourceId: freshSource.id }, seed.figures, seed.proposals)).toEqual({});
    });
  });

  describe('scope', () => {
    it('narrows categories by brand and unit', () => {
      const shared = seed.categories.find((c) => c.brandIds.length >= 2);
      const brandId = shared?.brandIds[0] as string;
      expect(categoriesInScope(seed.categories, { brandId }).map((c) => c.id)).toContain(shared?.id);
      expect(categoriesInScope(seed.categories, { businessUnitId: shared?.businessUnitId })).toEqual([shared]);
    });

    it('keeps one brand out of another brand share of voice, but shares the category figures', () => {
      const shares = seed.figures.filter((f) => f.kind === 'Share of voice');
      const [first, second] = shares;
      expect(figureInScope(first, { brandId: first.brandId }, seed.categories)).toBe(true);
      expect(figureInScope(second, { brandId: first.brandId }, seed.categories)).toBe(false);
    });

    it('keeps shared segments in every brand scope', () => {
      expect(segmentInScope({ brandIds: [] }, { brandId: 'BRD-004' }, seed.categories)).toBe(true);
      expect(segmentInScope({ brandIds: ['BRD-003'] }, { brandId: 'BRD-004' }, seed.categories)).toBe(false);
    });

    it('filters competitors by the brand they pressure', () => {
      const rival = db.competitors[0];
      const other = db.brands.find((b) => !rival.focusBrandIds.includes(b.id))?.id;
      expect(competitorInScope(rival, { brandId: rival.focusBrandIds[0] }, seed.categories)).toBe(true);
      expect(competitorInScope(rival, { brandId: other }, seed.categories)).toBe(false);
    });

    it('words a lens for a model', () => {
      expect(lensOfModel('B2B').unitNoun).toBe('accounts');
      expect(lensOfModel('B2C').unitNoun).toBe('households');
    });
  });
});

describe('M3.1 page', () => {
  const pack: DemoPackId = 'default';
  const seed = getMarketSeed(pack);
  const shared = getBrandMarketSeed(pack);
  const listening = getListeningSeed(pack);
  const db = getPackDB(pack);
  const sources = allSources(seed, pack);

  const view = {} as {
    entries: AnalysisEntry[];
    models: SizingModel[];
    figures: MarketFigure[];
    proposals: FigureProposal[];
    feed: CompetitorFeedItem[];
    sources: SourceEntry[];
    summaries: PublishedSummary[];
    audit: number;
    search: string;
  };

  function Probe() {
    view.entries = useCollection<AnalysisEntry>(MARKET_COLLECTIONS.analysis, seed.analysis).records;
    view.models = useCollection<SizingModel>(MARKET_COLLECTIONS.sizingModels, seed.sizingModels).records;
    view.figures = useCollection<MarketFigure>(MARKET_COLLECTIONS.figures, seed.figures).records;
    view.proposals = useCollection<FigureProposal>(MARKET_COLLECTIONS.proposals, seed.proposals).records;
    view.feed = useCollection<CompetitorFeedItem>(MARKET_COLLECTIONS.feed, seed.feed).records;
    view.sources = useCollection<SourceEntry>(BRAND_COLLECTIONS.sources, shared.sources).records;
    view.summaries = useCollection<PublishedSummary>('listening.publishedSummaries', listening.publishedSummaries).records;
    view.audit = useAuditRecords().length;
    view.search = useLocation().search;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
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
              h(TooltipProvider, null, h(ScopeTo, { scope, children: h(MarketIntelligencePage) }), h(Probe), h(MarketControls)),
            ),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const dialog = () => screen.getByRole('dialog');
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const tile = (id: string) => document.querySelector(`[data-tile-id="${id}"]`) as HTMLElement;
  const figure = (id: string) => view.figures.find((f) => f.id === id) as MarketFigure;
  const model = (id: string) => view.models.find((m) => m.id === id) as SizingModel;
  const categoryOf = (m: SizingModel) => seed.categories.find((c) => c.id === m.categoryId)?.name as string;

  const draft = seed.sizingModels.find((m) => m.status === 'Draft') as SizingModel;
  const locked = seed.sizingModels.find((m) => m.status === 'Approved') as SizingModel;
  const inReview = seed.sizingModels.find((m) => m.status === 'In review') as SizingModel;
  const openProposal = seed.proposals.find((p) => p.status === 'In review') as FigureProposal;

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps the overview panel as the first tab, with the scope in the header', () => {
    mount('/market');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Market sizing \(TAM|Market sizing/, { selector: 'h2' })).toBeInTheDocument();
    expect(screen.getByText(/Scope: All brands · All business units · All regions/)).toBeInTheDocument();
  });

  it('shows the active scope and the brand business-model wording in the header', () => {
    const b2b = db.brands.find((b) => businessModelOf(b.id, getEnterpriseDB(pack)) === 'B2B');
    mount('/market?tab=executive', 'CMO', { brandId: b2b?.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2b?.name}.*Industry and analyst analysis`))).toBeInTheDocument();
  });

  describe('FR-3.1.01', () => {
    const segment = shared.targetSegments[0];
    const here = seed.analysis.filter((e) => e.segmentId === segment.id);

    it('draws six PESTEL factors and four SWOT quadrants, with a stale badge on the old entry', () => {
      mount('/market?tab=analysis');
      for (const factor of [...PESTEL_FACTORS, ...SWOT_QUADRANTS]) expect(screen.getByTestId(`factor-${factor}`)).toBeInTheDocument();
      const stale = here.find((e) => isEntryStale(e, sources)) as AnalysisEntry;
      expect(within(screen.getByTestId(`factor-${stale.factor}`)).getByText('Stale')).toBeInTheDocument();
    });

    it('counts a newly added stale entry in the freshness KPI on the dashboard', () => {
      holdEveryBrand('Campaign Manager');
      mount('/market?tab=analysis', 'Campaign Manager');
      const before = analysisFreshness(view.entries, sources);
      click('Add economic entry');
      type('Finding', 'Old household spending read.');
      pick('Source', sources[1].name);
      type('Date', daysBefore(TODAY, 400));
      click('Save entry');
      expect(view.entries).toHaveLength(seed.analysis.length + 1);

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Executive view' }), { button: 0 });
      const kpi = tile('tile-analysis-freshness');
      expect(kpi).toHaveTextContent(`${before.stale + 1} stale of ${before.total + 1} entries.`);
      expect(kpi).toHaveAttribute('data-freshness', 'Stale');
    });

    it('holds the form open with field errors, and keeps what was typed', () => {
      mount('/market?tab=analysis', 'Campaign Manager');
      click('Add political entry');
      type('Finding', 'Typed before the error.');
      type('Date', '2027-03-01');
      click('Save entry');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(within(dialog()).getAllByText('Choose a source.').length).toBeGreaterThan(0);
      expect(screen.getByLabelText('Finding')).toHaveValue('Typed before the error.');
      expect(view.entries).toHaveLength(seed.analysis.length);
    });

    it('asks before deleting an entry', () => {
      mount('/market?tab=analysis', 'Campaign Manager');
      click(`Delete entry ${here[0].id}`);
      expect(view.entries).toHaveLength(seed.analysis.length);
      fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
      expect(view.entries).toHaveLength(seed.analysis.length - 1);
    });

    it('follows the region picked in the scope switcher', () => {
      const political = here.find((e) => e.regionId) as AnalysisEntry;
      const elsewhere = db.regions.find((r) => r.id !== political.regionId);
      mount('/market?tab=analysis', 'Executive', { regionId: elsewhere?.id });
      expect(within(screen.getByTestId('factor-Political')).queryByText(political.text)).toBeNull();
    });

    it('gives no edit controls to a read-only role', () => {
      mount('/market?tab=analysis', 'Executive');
      expect(screen.queryByRole('button', { name: 'Add economic entry' })).toBeNull();
      expect(screen.getByText(/Read only for your role/)).toBeInTheDocument();
    });
  });

  describe('FR-3.1.02', () => {
    const openCategory = (m: SizingModel) => pick('Category', categoryOf(m));

    it('updates outputs as an assumption changes, before anything is saved', () => {
      mount('/market?tab=sizing', 'Campaign Manager');
      openCategory(draft);
      const method = draft.headlineMethod;
      const key = method === 'top-down' ? 'Serviceable share' : 'Reachable share';
      const summary = screen.getByTestId('sizing-summary');
      const som = () => within(summary).getByTestId('output-som').textContent;
      const before = som();
      type(key, '1');
      expect(som()).not.toBe(before);
      expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
      expect(model(draft.id)).toEqual(draft);
      click('Save changes');
      const saved = driversOf(model(draft.id), method).find((d) => d.label === key);
      expect(saved).toMatchObject({ value: 1, reviewedOn: TODAY });
    });

    it('shows each assumption with its source and last review date', () => {
      mount('/market?tab=sizing', 'CMO');
      const driver = driversOf(locked, locked.headlineMethod).find((d) => d.kind === 'Assumption');
      const line = within(screen.getByTestId(`driver-${driver?.key}`));
      expect(line.getByTestId('sourced-figure')).toHaveTextContent(sourceById(sources, driver?.sourceId ?? '')?.name ?? 'none');
      expect(line.getByText(fmtDate(driver?.reviewedOn ?? ''))).toBeInTheDocument();
    });

    it('locks the summary after approval, so nothing can be typed', () => {
      mount('/market?tab=sizing', 'Campaign Manager');
      const driver = driversOf(locked, locked.headlineMethod)[0];
      expect(screen.getByLabelText(driver.label)).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
      expect(screen.getByLabelText('Locked')).toBeInTheDocument();
    });

    it('will not reopen without a reason, and logs the reason when given one', () => {
      mount('/market?tab=sizing', 'Campaign Manager');
      click('Reopen summary');
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Reopen summary' }));
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Give a reason for reopening.');
      expect(model(locked.id).status).toBe('Approved');

      type('Reason for reopening', 'New forecast wave changes the serviceable share.');
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Reopen summary' }));
      expect(model(locked.id).status).toBe('Draft');
      expect(model(locked.id).log[0]).toMatchObject({ action: 'Reopened', reason: 'New forecast wave changes the serviceable share.' });
      expect(screen.getByTestId('sizing-log')).toHaveTextContent('New forecast wave changes the serviceable share.');
      const driver = driversOf(locked, locked.headlineMethod)[0];
      expect(screen.getByLabelText(driver.label)).toBeEnabled();
    });

    it('lets the strategy lead approve and lock', () => {
      mount('/market?tab=sizing', 'CMO');
      openCategory(inReview);
      click('Approve and lock');
      expect(model(inReview.id)).toMatchObject({ status: 'Approved' });
      expect(model(inReview.id).summary).not.toBeNull();
      expect(screen.getByLabelText('Locked')).toBeInTheDocument();
    });

    /* XC-020: the analyst edits and the strategy lead approves; the Platform Admin, which did both, reads. */
    it('sets the live market size from the approved summary, keeping the old value', () => {
      const size = seed.figures.find((f) => f.sizingId === inReview.id) as MarketFigure;
      holdEveryBrand('Campaign Manager');
      mount('/market?tab=sizing', 'Campaign Manager');
      openCategory(inReview);
      const first = driversOf(inReview, inReview.headlineMethod)[0];
      type(first.label, String(first.value * 2));
      click('Save changes');
      expect(model(inReview.id).financeReview).toBeNull();
      cleanup();
      mount('/market?tab=sizing', 'CMO');
      openCategory(inReview);
      click('Approve and lock');
      expect(figure(size.id).value).toBeCloseTo(size.value * 2, -3);
      expect(figure(size.id).history[0]).toMatchObject({ value: size.value, reference: inReview.id });
    });

    it('logs one edit when one method changed', () => {
      mount('/market?tab=sizing', 'Campaign Manager');
      openCategory(draft);
      const first = driversOf(draft, draft.headlineMethod)[0];
      type(first.label, String(first.value + 1));
      click('Save changes');
      expect(model(draft.id).log).toHaveLength(draft.log.length + 1);
    });

    it('stops a bad value at the field, with a summary, and keeps what was typed', () => {
      mount('/market?tab=sizing', 'Campaign Manager');
      openCategory(draft);
      const assumption = driversOf(draft, draft.headlineMethod).find((d) => d.kind === 'Assumption') as (typeof draft.topDown)[number];
      type(assumption.label, '140');
      expect(screen.getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      expect(screen.getByLabelText(assumption.label)).toHaveValue('140');
    });

    it('records finance review as its own step', () => {
      mount('/market?tab=sizing', 'Executive');
      openCategory(draft);
      expect(screen.getByText('Finance has not reviewed this version.')).toBeInTheDocument();
      click('Record finance review');
      expect(model(draft.id).financeReview).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Approve and lock' })).toBeNull();
    });
  });

  describe('FR-3.1.03', () => {
    const unreviewed = seed.feed.find(isFeedItemHighlighted) as CompetitorFeedItem;
    const flagOf = (id: string) => row('market-feed', id).querySelector('[data-unreviewed]');

    it('keeps an unreviewed item highlighted until someone ticks it', () => {
      holdEveryBrand('Brand Manager');
      mount('/market?tab=competitors', 'Brand Manager');
      expect(flagOf(unreviewed.id)).not.toBeNull();
      expect(within(row('market-feed', unreviewed.id)).getByText('Unreviewed')).toBeInTheDocument();

      fireEvent.click(within(row('market-feed', unreviewed.id)).getByRole('checkbox'));
      expect(flagOf(unreviewed.id)).toBeNull();
      expect(view.feed.find((i) => i.id === unreviewed.id)?.reviewed).toBe(true);

      fireEvent.click(within(row('market-feed', unreviewed.id)).getByRole('checkbox'));
      expect(flagOf(unreviewed.id)).not.toBeNull();
    });

    it('shows pricing, launches, messaging and share on the profile', () => {
      mount('/market?tab=competitors', 'Brand Manager');
      const profile = seed.competitors[0];
      const line = within(row('market-competitors', profile.id));
      expect(line.getByText(profile.pricing)).toBeInTheDocument();
      expect(line.getByText(profile.messaging)).toBeInTheDocument();
      expect(line.getByText(`${profile.sharePct.toFixed(1)}%`)).toBeInTheDocument();
    });

    it('lets product marketing edit a competitor', () => {
      mount('/market?tab=competitors', 'Brand Manager');
      const rival = db.competitors[0];
      click(`Edit ${rival.name}`);
      type('Pricing', 'New list price.');
      click('Save profile');
      expect(within(row('market-competitors', rival.id)).getByText('New list price.')).toBeInTheDocument();
    });

    it('labels a sync as simulated and adds an unreviewed dated item, from the demo panel only (ADMIN-002)', () => {
      mount('/market?tab=competitors', 'Campaign Manager');
      const panel = screen.getByRole('group', { name: 'Market intelligence' });
      expect(screen.getAllByRole('button', { name: /^Simulate (Klue|Crayon) sync$/ }).every((b) => panel.contains(b))).toBe(true);
      fireEvent.click(within(panel).getByRole('button', { name: 'Simulate Klue sync' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Simulate' }));
      expect(view.feed).toHaveLength(seed.feed.length + 1);
      const added = view.feed[0];
      expect(added).toMatchObject({ provider: 'Klue', date: TODAY, reviewed: false });
      expect(flagOf(added.id)).not.toBeNull();
      /* XC-013: the feed note names its sources; the demo wording is in the one shell banner. */
      expect(screen.getByText(/land here\./)).toBeInTheDocument();
    });

    it('gives a read-only role a disabled tick and no edit button', () => {
      mount('/market?tab=competitors', 'Legal/Compliance Reviewer');
      expect(within(row('market-feed', unreviewed.id)).getByRole('checkbox')).toBeDisabled();
      expect(screen.queryByRole('button', { name: `Edit ${db.competitors[0].name}` })).toBeNull();
    });
  });

  describe('FR-3.1.04', () => {
    const unsourced = seed.figures.find((f) => !f.sourceId) as MarketFigure;

    it('flags the figure with no source in the log', () => {
      mount('/market?tab=sources');
      const line = within(row('market-figure-log', unsourced.id));
      expect(line.getAllByText('No source').length).toBeGreaterThan(0);
      expect(line.getByTestId('sourced-figure')).toHaveAttribute('data-flagged', 'true');
      expect(screen.getByTestId('source-log-counts')).toHaveTextContent('1 figure with no source');
      expect(screen.getByRole('tab', { name: /Source log \(1 flagged\)/ })).toBeInTheDocument();
    });

    it('carries source, date and confidence on every figure, for hover and for a screen reader', () => {
      mount('/market?tab=sources');
      const sourced = seed.figures.find((f) => f.sourceId) as MarketFigure;
      const name = sourceById(sources, sourced.sourceId)?.name as string;
      const text = within(row('market-figure-log', sourced.id)).getByTestId('sourced-figure').textContent;
      expect(text).toContain(`Source: ${name}`);
      expect(text).toContain('Date: ');
      expect(text).toContain(`Confidence: ${sourced.confidence}`);
    });

    it('lists every source with refresh status and owner, and the published listening summaries', () => {
      mount('/market?tab=sources');
      for (const source of shared.sources) {
        const line = within(row('market-sources', source.id));
        expect(line.getByText(source.name)).toBeInTheDocument();
        expect(line.getByText(isStale(source) ? 'Stale' : 'Fresh')).toBeInTheDocument();
      }
      const summary = listening.publishedSummaries[0];
      expect(within(row('market-sources', summary.id)).getByText(summary.title)).toBeInTheDocument();
    });

    it('shows a summary published later, with its date', () => {
      const later = publishSummary(listening.publishedSummaries[0], 'LPS-900', db.stakeholders[0].id, listening.publishedSummaries, `${TODAY}T08:00:00Z`);
      localStorage.clear();
      function Publish() {
        const { createIn, records } = useCollection<PublishedSummary>('listening.publishedSummaries', listening.publishedSummaries);
        useEffect(() => {
          if (!records.some((r) => r.id === later.id)) createIn(later);
        }, [createIn, records]);
        return null;
      }
      localStorage.setItem('marcomm-role', 'CMO');
      render(
        h(MemoryRouter, { initialEntries: ['/market?tab=sources'] },
          h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null,
            h(TooltipProvider, null, h(Publish), h(MarketIntelligencePage)))))) as never,
      );
      expect(within(row('market-sources', later.id)).getByText('Aug 13, 2026')).toBeInTheDocument();
    });

    it('marks a target row and clears a stale source when a refresh is recorded', () => {
      mount('/market?tab=sources&source=SRC-004', 'Campaign Manager');
      const stale = shared.sources.find((s) => isStale(s)) as SourceEntry;
      expect(row('market-sources', stale.id).querySelector('[data-target-row]')).not.toBeNull();
      click(`Record refresh of ${stale.name}`);
      expect(view.sources.find((s) => s.id === stale.id)?.date).toBe(TODAY);
      expect(within(row('market-sources', stale.id)).getByText('Fresh')).toBeInTheDocument();
    });
  });

  describe('FR-3.1.05', () => {
    const staleGrowth = seed.figures.find((f) => f.kind === 'Growth' && sourceById(sources, f.sourceId) && isStale(sourceById(sources, f.sourceId) as SourceEntry)) as MarketFigure;
    const freshGrowth = seed.figures.find((f) => f.kind === 'Growth' && !isStale(sourceById(sources, f.sourceId) as SourceEntry)) as MarketFigure;

    it('shows market size, growth, share of voice and competitor moves', () => {
      mount('/market?tab=executive', 'Executive');
      for (const name of ['Market size', 'Market growth', 'Share of voice', 'Competitor moves']) {
        expect(screen.getAllByText(name).length).toBeGreaterThan(0);
      }
    });

    it('marks a tile stale when its source is past the cycle, and leaves a fresh one alone', () => {
      mount('/market?tab=executive', 'Executive');
      const stale = tile(`tile-${staleGrowth.id}`);
      expect(within(stale).getByText('Stale')).toBeInTheDocument();
      expect(within(stale).getByTestId('stale-warning')).toBeInTheDocument();
      const fresh = tile(`tile-${freshGrowth.id}`);
      expect(within(fresh).getByText('Fresh')).toBeInTheDocument();
      expect(within(fresh).queryByTestId('stale-warning')).toBeNull();
    });

    it('links each tile to its source log entry', () => {
      mount('/market?tab=executive', 'Executive');
      const link = within(tile(`tile-${staleGrowth.id}`)).getByRole('link', { name: 'Source log entry' });
      expect(link).toHaveAttribute('href', sourceLogPath(staleGrowth.sourceId));
      fireEvent.click(link);
      expect(view.search).toBe(`?tab=sources&source=${staleGrowth.sourceId}`);
      expect(row('market-sources', staleGrowth.sourceId).querySelector('[data-target-row]')).not.toBeNull();
    });

    it('is read-only, whatever the role', () => {
      mount('/market?tab=executive', 'Platform Admin');
      const area = within(screen.getByTestId('executive-view'));
      expect(area.queryByRole('textbox')).toBeNull();
      expect(area.queryByRole('checkbox')).toBeNull();
      expect(area.queryByRole('button', { name: /^(save|approve|edit|propose|reopen|record)/i })).toBeNull();
    });

    it('explains an empty scope and offers one way out', () => {
      const unit = seed.categories.find((c) => c.brandIds.length === 1) ?? seed.categories[1];
      const outsider = db.brands.find((b) => !unit.brandIds.includes(b.id));
      mount('/market?tab=executive', 'CMO', { brandId: outsider?.id, businessUnitId: unit.businessUnitId });
      expect(screen.getByText(/none is in this scope/)).toBeInTheDocument();
      click('Show all brands');
      expect(screen.getByTestId('executive-view')).toBeInTheDocument();
    });

    it('filters by scope, showing a category with the brands that share it', () => {
      const category = seed.categories.find((c) => c.brandIds.length >= 2);
      mount('/market?tab=executive', 'CMO', { businessUnitId: category?.businessUnitId });
      expect(within(screen.getByTestId('executive-view')).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Portfolio', category?.name]);
      const names = category?.brandIds.map((id) => db.brands.find((b) => b.id === id)?.name).join(', ');
      expect(screen.getByText(new RegExp(`Shared by ${names}`))).toBeInTheDocument();
    });
  });

  describe('FR-3.1.06', () => {
    const live = seed.figures.find((f) => f.id === openProposal.figureId) as MarketFigure;

    it('leaves the live figure unchanged on rejection, and records the reason', () => {
      mount('/market?tab=refinement', 'CMO');
      click(`Review ${openProposal.id}`);
      type('Reason for the decision', 'The forecast is too old to move this.');
      click('Reject');
      expect(view.proposals.find((p) => p.id === openProposal.id)).toMatchObject({
        status: 'Rejected',
        decisionReason: 'The forecast is too old to move this.',
      });
      expect(figure(live.id)).toEqual(live);
    });

    it('replaces the live value on approval and keeps the previous one in history', () => {
      mount('/market?tab=refinement', 'CMO');
      click(`Review ${openProposal.id}`);
      type('Reason for the decision', 'Agreed.');
      click('Approve');
      expect(figure(live.id).value).toBe(openProposal.proposedValue);
      expect(figure(live.id).history[0]).toMatchObject({ value: live.value, reference: openProposal.id });
      click(`History of ${live.name}`);
      expect(within(screen.getByTestId('figure-history')).getByText(`${live.value.toFixed(1)}%`)).toBeInTheDocument();
    });

    it('needs a reason for either decision, and writes nothing without one', () => {
      mount('/market?tab=refinement', 'CMO');
      click(`Review ${openProposal.id}`);
      click('Approve');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Give a reason for this decision.');
      click('Reject');
      expect(view.proposals.find((p) => p.id === openProposal.id)?.status).toBe('In review');
      expect(figure(live.id)).toEqual(live);
    });

    it('lets an analyst propose from the flagged figure without moving it', () => {
      const unsourced = seed.figures.find((f) => !f.sourceId) as MarketFigure;
      mount(`/market?tab=refinement&figure=${unsourced.id}`, 'Campaign Manager');
      type('Proposed value (%)', '21');
      type('Why it should change', 'Now backed by the field estimate.');
      pick('Source', sources[5].name);
      click('Send for review');
      const made = view.proposals[0];
      expect(made).toMatchObject({ figureId: unsourced.id, status: 'In review', proposedValue: 21 });
      expect(figure(unsourced.id)).toEqual(unsourced);
      expect(screen.queryByRole('button', { name: `Review ${made.id}` })).toBeNull();
    });

    it('audits the decision', () => {
      mount('/market?tab=refinement', 'CMO');
      const before = view.audit;
      click(`Review ${openProposal.id}`);
      type('Reason for the decision', 'Agreed.');
      click('Approve');
      expect(view.audit).toBeGreaterThan(before);
    });
  });
});
