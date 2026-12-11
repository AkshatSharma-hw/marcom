/**
 * M5.1 Channel Strategy and Mix Planning: each FR's acceptance check, proved on every
 * pack, then again through the mounted page where the check is a block.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed, type TargetSegment } from '@/data/enterprise/brandMarket';
import {
  CREATIVE_COLLECTIONS,
  canUseInPlan,
  getChannelCreativeSeed,
  selectableChannels,
  type ChannelRegisterEntry,
} from '@/data/enterprise/channelCreative';
import {
  CHANNEL_COLLECTIONS,
  CHANNEL_KINDS,
  COMPARISON_PERIODS,
  DEMAND_GEN_DIRECTOR_ROLE,
  FINANCE_PARTNER_ROLE,
  MIX_STAGES,
  PAID_MEDIA_LEAD_ROLE,
  allocateSegment,
  approvalBlockers,
  approvedLines,
  approvedMaximum,
  assertChannelLinks,
  brandLines,
  brandsInScope,
  budgetBlockers,
  budgetPatches,
  canApprove,
  canEditChannel,
  canEditLine,
  canReceiveBudget,
  canReviewBudget,
  canSetBudget,
  channelBudgetRows,
  channelFromDraft,
  comparisonTiles,
  emptyChannelDraft,
  emptyLineDraft,
  fixedApplies,
  getChannelsSeed,
  gridBalances,
  hasErrors,
  lineFromDraft,
  lineState,
  mixComparison,
  mixGrid,
  percentShares,
  planRows,
  registerRows,
  reserveState,
  reviewState,
  splitAmounts,
  validateChannelDraft,
  validateLineDraft,
  validateSegmentBudget,
  validateSplitDraft,
  visibleBrandIds,
  type ChannelLine,
  type ChannelSignoff,
  type ChannelSplit,
  type LineDraft,
  type SegmentBudget,
} from '@/data/enterprise/channels';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ChannelsPage from '@/pages/ChannelsPage';
import { useCollection, type Collection } from '@/store/DataStore';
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
const add = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Everything the planner reads for one brand of one pack. */
function planOf(pack: (typeof PACKS)[number], brandId: string) {
  const edb = getEnterpriseDB(pack);
  const seed = getChannelsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const model = businessModelOf(brandId, edb);
  const rows = planRows(getBrandMarketSeed(pack).targetSegments, brandId, model);
  const lines = brandLines(seed.lines, brandId, rows);
  const limit = seed.limits.find((l) => l.brandId === brandId)?.amount ?? 0;
  const grid = mixGrid({ rows, brandId, lines, budgets: seed.segmentBudgets, channels });
  const budgetRows = channelBudgetRows({ lines, brandId, channels, splits: seed.splits, limit, signoffs: seed.signoffs });
  return { edb, seed, channels, model, rows, lines, limit, grid, budgetRows };
}

describe.each(PACKS)('channel strategy seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getChannelsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const segments = getBrandMarketSeed(pack).targetSegments;
  const edb = getEnterpriseDB(pack);

  it('has no dangling links, and is one stable object', () => {
    expect(assertChannelLinks(seed, db, channels, segments)).toEqual([]);
    expect(getChannelsSeed(pack)).toBe(seed);
  });

  it('stores exactly what the allocation rule produces', () => {
    expect(budgetPatches(seed.lines, seed.segmentBudgets)).toEqual([]);
  });

  it('holds ids that are unique in each collection', () => {
    for (const rows of [seed.lines, seed.segmentBudgets, seed.splits, seed.periodFacts, seed.planRates]) {
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    }
  });

  it('FR-5.1.01: the seeded unclassified channel cannot be used until it is classified', () => {
    const unclassified = channels.find((c) => !canUseInPlan(c)) as ChannelRegisterEntry;
    expect(selectableChannels(channels, 'mixed').map((c) => c.id)).not.toContain(unclassified.id);
    expect(seed.lines.map((l) => l.channelId)).not.toContain(unclassified.id);
    const classified = channels.map((c) => (c.id === unclassified.id ? { ...c, peso: 'Shared' as const } : c));
    expect(selectableChannels(classified, 'mixed').map((c) => c.id)).toContain(unclassified.id);
  });

  it('SC-09: no brand holds a line on a channel its model cannot select', () => {
    for (const brand of db.brands) {
      const offered = selectableChannels(channels, businessModelOf(brand.id, edb)).map((c) => c.id);
      for (const line of seed.lines.filter((l) => l.brandId === brand.id)) expect(offered).toContain(line.channelId);
    }
  });

  it('SC-09: a B2C brand cannot select a trade show, on the register or in a plan', () => {
    expect(selectableChannels(channels, 'B2C').map((c) => c.kind)).not.toContain('trade-show');
    expect(registerRows(channels, 'B2C').map((c) => c.kind)).not.toContain('trade-show');
    expect(registerRows(channels, 'B2B').map((c) => c.kind)).not.toContain('retail-media');
    expect(registerRows(channels).length).toBe(channels.length);
  });

  it('M5.1 coverage: each model has the channels the spec names for it', () => {
    const kinds = (model: 'B2B' | 'B2C') =>
      selectableChannels(channels.map((c) => ({ ...c, peso: c.peso || ('Paid' as const) })), model).map((c) => c.kind);
    expect(kinds('B2B')).toEqual(expect.arrayContaining(['abm', 'event', 'webinar', 'partner']));
    expect(kinds('B2C')).toEqual(expect.arrayContaining(['retail-media', 'sampling', 'influencer', 'loyalty']));
  });

  describe.each(db.brands.map((b) => [b.name, b.id]))('%s', (_name, brandId) => {
    const plan = planOf(pack, brandId);

    it('FR-5.1.02: the column totals equal the budget total, per segment and overall', () => {
      expect(gridBalances(plan.grid)).toBe(true);
      for (const row of plan.grid.rows) {
        const columns = add(MIX_STAGES.map((stage) => row.cells[stage].total));
        expect(columns, row.segment.name).toBe(row.segmentBudget);
        expect(row.unallocated).toBe(0);
      }
      expect(add(MIX_STAGES.map((stage) => plan.grid.stageTotals[stage]))).toBe(plan.grid.budgetTotal);
      expect(plan.grid.budgetTotal).toBeGreaterThan(0);
    });

    it('FR-5.1.02: each channel shows a share, and a funded segment adds up to 100.0%', () => {
      for (const row of plan.grid.rows.filter((r) => r.hasBudget)) {
        const shares = MIX_STAGES.flatMap((stage) => row.cells[stage].chips.map((chip) => chip.sharePct));
        expect(Math.round(add(shares) * 10) / 10).toBe(100);
      }
    });

    it('the planner, the split and the comparison all read the same money', () => {
      const comparison = mixComparison({
        facts: plan.seed.periodFacts,
        rates: plan.seed.planRates,
        lines: plan.lines,
        channels: plan.channels,
        brandId,
        periodId: COMPARISON_PERIODS[0].id,
      });
      const allocated = plan.grid.budgetTotal - plan.grid.unallocated;
      expect(add(plan.budgetRows.map((r) => r.budget))).toBe(allocated);
      expect(comparison.totals.plan.spend).toBe(allocated);
    });

    it('FR-5.1.03: seeds a line with no review date, which receives nothing', () => {
      const blocked = plan.lines.filter((l) => !canReceiveBudget(l));
      expect(blocked).toHaveLength(1);
      expect(budgetBlockers(blocked[0])).toEqual(['Set a review date.']);
      expect(blocked[0].budget).toBe(0);
      expect(lineState(blocked[0], plan.budgetRows)).toBe('Blocked');
    });

    it('FR-5.1.04: seeds a channel above the reserve limit, waiting on an approver', () => {
      const waiting = plan.budgetRows.filter((r) => r.reserve === 'Needs approver');
      expect(waiting.length).toBeGreaterThan(0);
      for (const row of waiting) {
        expect(row.budget).toBeGreaterThan(plan.limit);
        expect(approvedMaximum(plan.lines, brandId, row.id)).toBe(0);
      }
    });

    it('FR-5.1.04: every channel budget splits exactly, and the split is a real one', () => {
      for (const row of plan.budgetRows) {
        expect(row.parts.brand + row.parts.performance + row.parts.test, row.channelName).toBe(row.budget);
        expect(row.brandPct + row.performancePct + row.testPct).toBe(100);
        expect(row.parts.test).toBeGreaterThan(0);
        expect(row.usesDefaultSplit).toBe(false);
      }
    });

    it('FR-7.3.01: leaves approved lines for M7.3 to read', () => {
      const approved = approvedLines(plan.lines, brandId);
      expect(approved.length).toBeGreaterThan(0);
      for (const line of approved) {
        expect(line.budget).toBeGreaterThan(0);
        expect(line.approverStakeholderId).toBeTruthy();
      }
    });

    it('FR-5.1.05: switching the period moves all three measures, from one function', () => {
      const read = (periodId: string) =>
        mixComparison({
          facts: plan.seed.periodFacts,
          rates: plan.seed.planRates,
          lines: plan.lines,
          channels: plan.channels,
          brandId,
          periodId,
        });
      const [first, second] = COMPARISON_PERIODS.map((p) => read(p.id));
      expect(second.totals.comparison.reach).not.toBe(first.totals.comparison.reach);
      expect(second.totals.comparison.costPerReached).not.toBe(first.totals.comparison.costPerReached);
      expect(second.rows.map((r) => r.comparison.sharePct)).not.toEqual(first.rows.map((r) => r.comparison.sharePct));
      /* The current mix and the plan stay put, because only the comparison moved. */
      expect(second.totals.current).toEqual(first.totals.current);
      expect(second.totals.plan).toEqual(first.totals.plan);
      for (const column of ['current', 'comparison', 'plan'] as const) {
        expect(Math.round(add(first.rows.map((r) => r[column].sharePct)) * 10) / 10, column).toBe(100);
      }
    });

    it('SC-07 and the KPI convention: each tile has a unit, a period, a refresh and a source', () => {
      const comparison = mixComparison({
        facts: plan.seed.periodFacts,
        rates: plan.seed.planRates,
        lines: plan.lines,
        channels: plan.channels,
        brandId,
        periodId: COMPARISON_PERIODS[0].id,
      });
      for (const tile of comparisonTiles(comparison, 'account', 'USD')) {
        expect(tile.unitLabel).toBeTruthy();
        expect(tile.definition).toBeTruthy();
        expect(tile.periodLabel).toContain('Q3 2026');
        expect(tile.lastRefreshAt).toBeTruthy();
        expect(tile.sourceLabel).toContain('Seeded');
      }
    });

    it('M5.1 coverage: a persona has its own mix, and its columns add up to its budget', () => {
      const personaIds = [...new Set(plan.lines.map((l) => l.personaId).filter(Boolean))];
      expect(personaIds.length).toBeGreaterThan(0);
      for (const personaId of personaIds) {
        const grid = mixGrid({
          rows: plan.rows,
          brandId,
          lines: plan.lines,
          budgets: plan.seed.segmentBudgets,
          channels: plan.channels,
          personaId,
        });
        expect(gridBalances(grid)).toBe(true);
        expect(grid.budgetTotal).toBeGreaterThan(0);
        expect(grid.budgetTotal).toBeLessThan(plan.grid.budgetTotal);
      }
    });
  });
});

const line = (patch: Partial<ChannelLine> = {}): ChannelLine => ({
  id: 'L1',
  brandId: 'B',
  segmentId: 'S',
  stage: 'awareness',
  channelId: 'C',
  personaId: '',
  weight: 10,
  budget: 0,
  hypothesis: 'It works.',
  criteria: [{ kpiId: 'K', target: 5 }],
  reviewDate: '2026-12-01',
  status: 'Draft',
  approverStakeholderId: '',
  approvedOn: '',
  ...patch,
});

const channel = (patch: Partial<ChannelRegisterEntry> = {}): ChannelRegisterEntry => ({
  id: 'C',
  name: 'Channel',
  kind: 'email',
  peso: 'Owned',
  applies: 'both',
  status: 'Active',
  ownerStakeholderId: 'OWNER',
  ...patch,
});

describe('ADT-003: the Meridian plan funds paid media from its own channels', () => {
  const db = getPackDB('cpg');
  const seed = getChannelsSeed('cpg');
  const { channels } = getChannelCreativeSeed('cpg');
  const idOf = (name: string) => channels.find((c) => c.name === name)?.id ?? '?';

  it('registers programmatic display as a paid channel on this pack only', () => {
    expect(channels.find((c) => c.name === 'Programmatic display')).toMatchObject({ kind: 'programmatic', peso: 'Paid' });
    for (const pack of PACKS) {
      expect(getChannelCreativeSeed(pack).channels.map((c) => c.name)).not.toContain('Programmatic display');
    }
  });

  /* CHAN-007: the Meridian register has no account-based marketing, so no brand plans it. */
  it('approves programmatic display, retail media and paid social on every brand', () => {
    for (const brand of db.brands) {
      const media = ['Programmatic display', 'Retail media', 'Paid and organic social'];
      for (const name of media) expect(approvedMaximum(seed.lines, brand.id, idOf(name)), `${brand.id} ${name}`).toBeGreaterThan(0);
    }
  });

  it('WF-010 / ADT-005: approves more paid media where the plan books more, inside each segment and the plan total', () => {
    expect(
      Object.fromEntries(
        [
          ['BRD-001', 'Programmatic display'], ['BRD-001', 'Retail media'],
          ['BRD-002', 'Programmatic display'], ['BRD-002', 'Retail media'], ['BRD-002', 'Paid and organic social'],
          ['BRD-003', 'Programmatic display'], ['BRD-003', 'Retail media'], ['BRD-003', 'Paid and organic social'],
        ].map(([brandId, name]) => [`${brandId} ${name}`, approvedMaximum(seed.lines, brandId, idOf(name))]),
      ),
    ).toEqual({
      'BRD-001 Programmatic display': 11_700,
      'BRD-001 Retail media': 12_600,
      'BRD-002 Programmatic display': 4_700,
      'BRD-002 Retail media': 3_900,
      'BRD-002 Paid and organic social': 3_200,
      'BRD-003 Programmatic display': 6_200,
      'BRD-003 Retail media': 33_600,
      'BRD-003 Paid and organic social': 28_200,
    });
    for (const budget of seed.segmentBudgets) {
      const held = seed.lines.filter((l) => l.brandId === budget.brandId && l.segmentId === budget.segmentId).reduce((n, l) => n + l.budget, 0);
      const approved = approvedLines(seed.lines, budget.brandId).filter((l) => l.segmentId === budget.segmentId).reduce((n, l) => n + l.budget, 0);
      expect(approved, budget.id).toBeLessThanOrEqual(budget.total);
      expect(held, budget.id).toBe(budget.total);
    }
    /* The plan totals stay as they were: €500,000 for Sparkle Dish and Hearth Tea, €210,000 for Glow Pure. */
    const planTotal = (brandId: string) => seed.lines.filter((l) => l.brandId === brandId).reduce((n, l) => n + l.budget, 0);
    expect(['BRD-001', 'BRD-002', 'BRD-003'].map(planTotal)).toEqual([500_000, 210_000, 500_000]);
  });

  it('still seeds a channel above the reserve limit, waiting on an approver, and keeps its links', () => {
    expect(assertChannelLinks(seed, db, channels, getBrandMarketSeed('cpg').targetSegments)).toEqual([]);
    expect(budgetPatches(seed.lines, seed.segmentBudgets)).toEqual([]);
    for (const brand of db.brands) {
      const limit = seed.limits.find((l) => l.brandId === brand.id)?.amount ?? 0;
      const lines = seed.lines.filter((l) => l.brandId === brand.id);
      const rows = channelBudgetRows({ lines, brandId: brand.id, channels, splits: seed.splits, limit, signoffs: seed.signoffs });
      const waiting = rows.filter((r) => r.reserve === 'Needs approver');
      expect(waiting.length, brand.id).toBeGreaterThan(0);
      for (const row of waiting) expect(approvedMaximum(seed.lines, brand.id, row.id)).toBe(0);
    }
  });
});

describe('FR-5.1.01 register rules', () => {
  const ctx = { channels: [channel()], lines: [] as ChannelLine[], modelOf: () => 'mixed' as const };

  it('offers every kind the requirement names', () => {
    const offered = CHANNEL_KINDS.map((k) => k.label.toLowerCase());
    for (const kind of [
      'email', 'social', 'web', 'press', 'intranet', 'event', 'sms', 'print', 'ads', 'retail media', 'podcast',
      'affiliate', 'out-of-home', 'direct mail', 'sampling', 'influencer',
    ]) {
      expect(offered, kind).toContain(kind);
    }
  });

  it('labels every kind the seed uses', () => {
    const values = CHANNEL_KINDS.map((k) => k.value);
    for (const c of getChannelCreativeSeed('default').channels) expect(values, c.kind).toContain(c.kind);
  });

  it('requires a name, a kind and an owner, and no duplicate name', () => {
    const errors = validateChannelDraft(emptyChannelDraft(''), ctx);
    expect(Object.keys(errors).sort()).toEqual(['kind', 'name', 'ownerStakeholderId']);
    const copy = { ...emptyChannelDraft('O'), kind: 'email', name: ' channel ' };
    expect(validateChannelDraft(copy, ctx).name).toBe('A channel already has this name.');
  });

  it('allows a channel with no class, which then cannot be used', () => {
    const draft = { ...emptyChannelDraft('O'), kind: 'email', name: 'New' };
    expect(hasErrors(validateChannelDraft(draft, ctx))).toBe(false);
    expect(canUseInPlan(channelFromDraft(draft, 'N'))).toBe(false);
  });

  it('SC-09: a trade show kind is B2B whatever the form says, so B2C can never pick it', () => {
    expect(fixedApplies('trade-show')).toBe('B2B');
    expect(fixedApplies('retail-media')).toBe('B2C');
    expect(fixedApplies('email')).toBeNull();
    const draft = { ...emptyChannelDraft('O'), kind: 'trade-show', name: 'Expo', peso: 'Paid' as const, applies: 'both' as const };
    expect(validateChannelDraft(draft, ctx).applies).toContain('B2B only');
    expect(selectableChannels([channelFromDraft(draft, 'N')], 'B2C')).toEqual([]);
  });

  it('a channel in a plan cannot lose its class, or the brands that plan it', () => {
    const used = { ...ctx, channelId: 'C', lines: [line()], modelOf: () => 'B2C' as const };
    const base = { ...emptyChannelDraft('O'), name: 'Channel', kind: 'email', peso: 'Owned' as const };
    expect(validateChannelDraft({ ...base, peso: '' }, used).peso).toContain('must keep a PESO class');
    expect(validateChannelDraft({ ...base, applies: 'B2B' }, used).applies).toContain('would hide it');
    expect(hasErrors(validateChannelDraft(base, used))).toBe(false);
  });
});

describe('FR-5.1.02 allocation', () => {
  it('shares a segment by weight and adds up exactly, even when the weights do not divide', () => {
    const lines = [line({ id: 'A', weight: 1 }), line({ id: 'B', weight: 1 }), line({ id: 'C', weight: 1 })];
    const { amounts, unallocated } = allocateSegment(100_000, lines);
    expect(add(Object.values(amounts))).toBe(100_000);
    expect(unallocated).toBe(0);
  });

  it('keeps every part exact on an amount that is not a round figure', () => {
    const { amounts } = allocateSegment(100_050, [line({ id: 'A', weight: 3 }), line({ id: 'B', weight: 7 })]);
    expect(add(Object.values(amounts))).toBe(100_050);
  });

  it('holds an approved line, and shares only the rest', () => {
    const lines = [
      line({ id: 'A', status: 'Approved', budget: 40_000, weight: 1 }),
      line({ id: 'B', weight: 1 }),
      line({ id: 'C', weight: 3 }),
    ];
    expect(allocateSegment(100_000, lines).amounts).toEqual({ A: 40_000, B: 15_000, C: 45_000 });
  });

  it('gives nothing to a line that fails FR-5.1.03, and shows the money as unallocated', () => {
    const { amounts, unallocated } = allocateSegment(50_000, [line({ reviewDate: '' })]);
    expect(amounts).toEqual({ L1: 0 });
    expect(unallocated).toBe(50_000);
  });

  it('does not spread money evenly across zero weights', () => {
    expect(allocateSegment(50_000, [line({ id: 'A', weight: 0 }), line({ id: 'B', weight: 0 })]).unallocated).toBe(50_000);
  });

  it('percent shares carry one decimal and add up to exactly 100.0', () => {
    const shares = percentShares([1, 1, 1]);
    expect(shares.map((s) => s * 10).every((s) => Math.abs(s - Math.round(s)) < 1e-9)).toBe(true);
    expect(Math.round(add(shares) * 10)).toBe(1000);
    expect(percentShares([0, 0])).toEqual([0, 0]);
  });

  it('flags only the stored budgets that have moved', () => {
    const budgets: SegmentBudget[] = [{ id: 'SB', brandId: 'B', segmentId: 'S', total: 10_000 }];
    expect(budgetPatches([line({ budget: 10_000 })], budgets)).toEqual([]);
    expect(budgetPatches([line({ budget: 9_000 })], budgets)).toEqual([{ id: 'L1', budget: 10_000 }]);
  });

  it('a live segment is a row, with no budget until one is set', () => {
    const row = { id: 'NEW', name: 'New', brandIds: [], applies: 'both', isTarget: false, personaIds: [] } as unknown as TargetSegment;
    const grid = mixGrid({ rows: [row], brandId: 'B', lines: [], budgets: [], channels: [] });
    expect(grid.rows[0].hasBudget).toBe(false);
    expect(gridBalances(grid)).toBe(true);
  });

  it('shows a segment budget nothing has claimed as unallocated, and still balances', () => {
    const row = { id: 'S', name: 'S', brandIds: [], applies: 'both', isTarget: true, personaIds: [] } as unknown as TargetSegment;
    const budgets: SegmentBudget[] = [{ id: 'SB', brandId: 'B', segmentId: 'S', total: 80_000 }];
    const grid = mixGrid({ rows: [row], brandId: 'B', lines: [], budgets, channels: [] });
    expect(grid.unallocated).toBe(80_000);
    expect(grid.budgetTotal).toBe(80_000);
    expect(gridBalances(grid)).toBe(true);
  });

  it('a segment budget cannot go below what approved lines hold', () => {
    expect(validateSegmentBudget('abc', [])).toBeTruthy();
    expect(validateSegmentBudget('1000', [{ budget: 2000 }])).toContain('Reopen');
    expect(validateSegmentBudget('2000', [{ budget: 2000 }])).toBeUndefined();
  });
});

describe('FR-5.1.03 success criteria', () => {
  const slot = { brandId: 'B', segmentId: 'S', stage: 'awareness' as const };
  const ctx = { slot, offered: [{ id: 'C' }], lines: [] as ChannelLine[], segmentPersonaIds: ['P1'] };
  const good: LineDraft = {
    ...emptyLineDraft(),
    channelId: 'C',
    hypothesis: 'It works.',
    criteria: [{ kpiId: 'K', target: '5' }],
    reviewDate: '2026-12-01',
  };

  it('needs a hypothesis, a criterion with a target and a review date to receive budget', () => {
    expect(canReceiveBudget(line())).toBe(true);
    expect(budgetBlockers(line({ hypothesis: ' ' }))).toEqual(['Add a hypothesis.']);
    expect(budgetBlockers(line({ criteria: [] }))).toEqual(['Add at least one success criterion with a target.']);
    expect(budgetBlockers(line({ criteria: [{ kpiId: 'K', target: 0 }] }))).toHaveLength(1);
    expect(budgetBlockers(line({ reviewDate: '' }))).toEqual(['Set a review date.']);
  });

  it('blocks saving without a review date, and passes with one', () => {
    expect(validateLineDraft({ ...good, reviewDate: '' }, ctx).reviewDate).toBe('Set a review date.');
    expect(validateLineDraft({ ...good, reviewDate: TODAY }, ctx).reviewDate).toBe('Set a review date after today.');
    expect(hasErrors(validateLineDraft(good, ctx))).toBe(false);
  });

  it('blocks every other missing part, next to its field', () => {
    const errors = validateLineDraft(
      { ...good, channelId: '', hypothesis: '', weight: '0', criteria: [{ kpiId: '', target: '' }] },
      ctx,
    );
    expect(errors).toMatchObject({
      channelId: 'Choose a channel.',
      hypothesis: 'Enter a hypothesis.',
      weight: 'Enter a whole number above zero.',
      'criteria.0.kpiId': 'Choose measure 1.',
      'criteria.0.target': 'Enter target 1 above zero.',
    });
    expect(validateLineDraft({ ...good, criteria: [] }, ctx).criteria).toBeTruthy();
  });

  it('FR-5.1.01 and SC-09: refuses a channel that is not offered, whatever the form sends', () => {
    expect(validateLineDraft({ ...good, channelId: 'TRADE-SHOW' }, ctx).channelId).toBe('This channel cannot be used in this plan.');
  });

  it('refuses the same channel twice in a cell, but allows it for another persona', () => {
    const lines = [line({ id: 'OTHER' })];
    expect(validateLineDraft(good, { ...ctx, lines }).channelId).toBe('This channel is already in this cell.');
    expect(validateLineDraft({ ...good, personaId: 'P1' }, { ...ctx, lines }).channelId).toBeUndefined();
    expect(validateLineDraft(good, { ...ctx, lines, lineId: 'OTHER' }).channelId).toBeUndefined();
  });

  it('refuses a persona the segment does not hold', () => {
    expect(validateLineDraft({ ...good, personaId: 'P9' }, ctx).personaId).toBeTruthy();
  });

  it('turns a draft into a line that starts unapproved', () => {
    expect(lineFromDraft(good, 'NEW', slot)).toMatchObject({ id: 'NEW', status: 'Draft', weight: 10, budget: 0 });
  });
});

describe('FR-5.1.04 budget split and reserve limit', () => {
  const row = (reserve: 'Within limit' | 'Needs approver') =>
    [{ id: 'C', channelName: 'Channel', reserve }] as unknown as Parameters<typeof approvalBlockers>[1];

  it('splits exactly, and handles a part set to zero', () => {
    expect(splitAmounts(100_000, { brandPct: 30, performancePct: 60, testPct: 10 })).toEqual({
      brand: 30_000, performance: 60_000, test: 10_000,
    });
    expect(splitAmounts(99_900, { brandPct: 33, performancePct: 33, testPct: 34 })).toSatisfy(
      (p: { brand: number; performance: number; test: number }) => p.brand + p.performance + p.test === 99_900,
    );
    expect(splitAmounts(1000, { brandPct: 0, performancePct: 100, testPct: 0 })).toEqual({ brand: 0, performance: 1000, test: 0 });
    expect(splitAmounts(0, { brandPct: 50, performancePct: 50, testPct: 0 })).toEqual({ brand: 0, performance: 0, test: 0 });
  });

  it('refuses a split that does not add up to 100%', () => {
    expect(validateSplitDraft({ brandPct: '50', performancePct: '30', testPct: '10' }).total).toContain('90%');
    expect(validateSplitDraft({ brandPct: '', performancePct: '30', testPct: '10' }).brandPct).toBeTruthy();
    expect(hasErrors(validateSplitDraft({ brandPct: '50', performancePct: '40', testPct: '10' }))).toBe(false);
  });

  it('a budget above the limit needs an approver, and a signature only covers its amount', () => {
    expect(reserveState(100, 100)).toBe('Within limit');
    expect(reserveState(101, 100)).toBe('Needs approver');
    expect(reserveState(101, 100, { approvedAmount: 101 })).toBe('Approved above limit');
    expect(reserveState(102, 100, { approvedAmount: 101 })).toBe('Needs approver');
  });

  it('a line on a channel waiting for an approver cannot be approved', () => {
    const blockers = approvalBlockers(line({ budget: 5000 }), row('Needs approver'));
    expect(blockers[0]).toContain('needs an approver');
    expect(approvalBlockers(line({ budget: 5000 }), row('Within limit'))).toEqual([]);
    expect(lineState(line({ budget: 5000 }), row('Needs approver'))).toBe('Needs approver');
  });

  it('a line with no budget, or no criteria, cannot be approved', () => {
    expect(approvalBlockers(line({ budget: 0 }), row('Within limit'))).toEqual(['This line has no budget to approve.']);
    expect(approvalBlockers(line({ reviewDate: '' }), row('Within limit'))).toEqual(['Set a review date.']);
  });

  it('falls back to a split for the PESO class, and says so', () => {
    const args = { lines: [line({ budget: 1000 })], brandId: 'B', channels: [channel()], limit: 5000, signoffs: [] };
    expect(channelBudgetRows({ ...args, splits: [] })[0]).toMatchObject({ usesDefaultSplit: true, brandPct: 55 });
    const saved: ChannelSplit = { id: 'X', brandId: 'B', channelId: 'C', brandPct: 10, performancePct: 80, testPct: 10 };
    expect(channelBudgetRows({ ...args, splits: [saved] })[0]).toMatchObject({ usesDefaultSplit: false, brandPct: 10 });
  });

  it('a finance review lapses when the budget moves', () => {
    expect(reviewState(100)).toBe('Not reviewed');
    expect(reviewState(100, { reviewedAmount: 100 })).toBe('Reviewed');
    expect(reviewState(120, { reviewedAmount: 100 })).toBe('Changed since review');
  });

  it('FR-7.3.01: the maximum counts approved lines only', () => {
    const lines = [line({ id: 'A', status: 'Approved', budget: 3000 }), line({ id: 'B', budget: 9000 })];
    expect(approvedMaximum(lines, 'B', 'C')).toBe(3000);
    expect(approvedMaximum(lines, 'OTHER', 'C')).toBe(0);
  });
});

describe('roles and scope', () => {
  it('maps the spec roles to constants', () => {
    expect([DEMAND_GEN_DIRECTOR_ROLE, PAID_MEDIA_LEAD_ROLE, FINANCE_PARTNER_ROLE]).toEqual(['CMO', 'Campaign Manager', 'Executive']);
  });

  it('only the director approves, only finance reviews', () => {
    expect(canApprove('CMO')).toBe(true);
    expect(canApprove('Campaign Manager')).toBe(false);
    expect(canApprove('Executive')).toBe(false);
    expect(canReviewBudget('Executive')).toBe(true);
    expect(canReviewBudget('CMO')).toBe(false);
  });

  /* CHAN-012 changed this: a register channel is its owner's and the CMO's only. The
     Campaign Manager used to edit any channel by role; now only the ones it owns. */
  it('a channel lead edits their own channel and no other; the CMO edits any', () => {
    expect(canEditChannel('PR Manager', channel(), 'OWNER')).toBe(true);
    expect(canEditChannel('PR Manager', channel(), 'SOMEONE')).toBe(false);
    expect(canEditChannel('Executive', channel(), 'SOMEONE')).toBe(false);
    expect(canEditChannel('Campaign Manager', channel(), 'SOMEONE')).toBe(false);
    expect(canEditChannel('Campaign Manager', channel(), 'OWNER')).toBe(true);
    expect(canEditChannel('CMO', channel(), 'SOMEONE')).toBe(true);
  });

  it('a channel lead who reads the money places lines on their own channel only, on a brand they hold', () => {
    expect(canEditLine('VP of Digital Marketing', channel(), 'OWNER', 'B1', ['B1'])).toBe(true);
    expect(canEditLine('VP of Digital Marketing', channel(), 'SOMEONE', 'B1', ['B1'])).toBe(false);
    expect(canEditLine('VP of Digital Marketing', channel(), 'OWNER', 'B1', ['B2'])).toBe(false);
  });

  it('SC-04: nobody edits a line on a brand they do not hold, except the director', () => {
    expect(canEditLine('Campaign Manager', channel(), 'A', 'B1', ['B2'])).toBe(false);
    expect(canEditLine('Campaign Manager', channel(), 'A', 'B1', ['B1'])).toBe(true);
    expect(canEditLine('PR Manager', channel(), 'OWNER', 'B1', ['B2'])).toBe(false);
    expect(canEditLine('CMO', channel(), 'A', 'B1', [])).toBe(true);
    expect(canSetBudget('Campaign Manager', 'B1', ['B2'])).toBe(false);
    expect(canSetBudget('Executive', 'B1', ['B1'])).toBe(false);
  });

  it('SC-04: a user sees only assigned brands; the CMO sees all', () => {
    const brands = [{ id: 'B1' }, { id: 'B2' }];
    expect(visibleBrandIds('Campaign Manager', ['B2'], brands)).toEqual(['B2']);
    expect(visibleBrandIds('CMO', [], brands)).toEqual(['B1', 'B2']);
  });

  it('scope narrows the brands, through where each brand has campaigns', () => {
    const campaigns = [
      { brandId: 'B1', businessUnitId: 'U1', regionIds: ['R1'] },
      { brandId: 'B2', businessUnitId: 'U2', regionIds: ['R2'] },
    ];
    expect(brandsInScope(['B1', 'B2'], {}, campaigns)).toEqual(['B1', 'B2']);
    expect(brandsInScope(['B1', 'B2'], { brandId: 'B2' }, campaigns)).toEqual(['B2']);
    expect(brandsInScope(['B1'], { brandId: 'B2' }, campaigns)).toEqual([]);
    expect(brandsInScope(['B1', 'B2'], { businessUnitId: 'U1' }, campaigns)).toEqual(['B1']);
    expect(brandsInScope(['B1', 'B2'], { regionId: 'R2' }, campaigns)).toEqual(['B2']);
  });
});

describe('the mounted page', () => {
  const db = getPackDB('default');
  const edb = getEnterpriseDB('default');
  const creative = getChannelCreativeSeed('default');
  const market = getBrandMarketSeed('default');
  const seed = getChannelsSeed('default');
  const modelOf = (id: string) => businessModelOf(id, edb);
  const b2c = db.brands.find((b) => modelOf(b.id) === 'B2C')!;
  const b2b = db.brands.find((b) => modelOf(b.id) === 'B2B')!;
  const unclassified = creative.channels.find((c) => !canUseInPlan(c))!;
  const manager = db.stakeholders.find((s) => s.role === 'Campaign Manager')!;
  const missed = db.brands.find((b) => !manager.brandIds.includes(b.id))!;
  const held = db.brands.find((b) => manager.brandIds.includes(b.id))!;
  const blockedOf = (brandId: string) => seed.lines.find((l) => l.brandId === brandId && !canReceiveBudget(l))!;

  const view = {} as {
    lines: Collection<ChannelLine>;
    channels: Collection<ChannelRegisterEntry>;
    segments: Collection<TargetSegment>;
    signoffs: ChannelSignoff[];
    splits: ChannelSplit[];
  };

  function Probe() {
    view.lines = useCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, seed.lines);
    view.channels = useCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, creative.channels);
    view.segments = useCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments);
    view.signoffs = useCollection<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs, seed.signoffs).records;
    view.splits = useCollection<ChannelSplit>(CHANNEL_COLLECTIONS.splits, seed.splits).records;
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
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(ChannelsPage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const options = (label: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    return offered;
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
  const money = (id: string) => Number((screen.getByTestId(id).textContent ?? '').replace(/[^0-9]/g, ''));
  const firstChip = (brandId: string, predicate: (l: ChannelLine) => boolean) =>
    seed.lines.find((l) => l.brandId === brandId && predicate(l))!;

  const expectBalanced = () => {
    const columns = add(MIX_STAGES.map((stage) => money(`mix-stage-total-${stage}`)));
    const unallocated = screen.queryByTestId('mix-unallocated') ? money('mix-unallocated') : 0;
    expect(columns + unallocated).toBe(money('mix-budget-total'));
    expect(screen.getByTestId('mix-reconcile')).toHaveTextContent('add up to the budget total');
  };

  const fillNewLine = (channelName: RegExp, opts: { reviewDate?: string } = {}) => {
    pick('Channel', channelName);
    fireEvent.change(screen.getByLabelText('Hypothesis'), { target: { value: 'Worth a test.' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Measure 1' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    type('Target 1', '20');
    if (opts.reviewDate) type('Review date', opts.reviewDate);
  };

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

  it('shows the active scope in the header', () => {
    mount('/channels', 'CMO', { brandId: b2c.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2c.name}`))).toBeInTheDocument();
  });

  describe('FR-5.1.01 register', () => {
    it('lists name, kind, class, owner and status, and shows the seeded channel as unusable', () => {
      mount('/channels');
      const seeded = within(row('channels-register', unclassified.id));
      expect(seeded.getByText(unclassified.name)).toBeInTheDocument();
      expect(seeded.getByText('No PESO class')).toBeInTheDocument();
      expect(seeded.getByText('No: needs a PESO class')).toBeInTheDocument();
      expect(seeded.getByText('Planned')).toBeInTheDocument();
      expect(seeded.getByText(db.stakeholders.find((s) => s.id === unclassified.ownerStakeholderId)!.name)).toBeInTheDocument();
    });

    it('offers every kind when adding a channel', () => {
      mount('/channels');
      click('Add channel');
      const kinds = options('Kind');
      for (const kind of ['Email', 'SMS', 'Retail media', 'Out-of-home', 'Direct mail', 'Sampling', 'Influencer']) {
        expect(kinds).toContain(kind);
      }
    });

    it('keeps a failed save on screen, then adds the channel', () => {
      mount('/channels');
      click('Add channel');
      type('Name', 'Pop-up stores');
      click('Save channel');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(within(dialog()).getByLabelText('Name')).toHaveValue('Pop-up stores');
      pick('Kind', 'Event');
      click('Save channel');
      expect(view.channels.records.find((c) => c.name === 'Pop-up stores')).toMatchObject({ kind: 'event', peso: '' });
    });

    it('SC-09: a new trade show cannot be tagged for B2C on the form', () => {
      mount('/channels');
      click('Add channel');
      pick('Kind', 'Trade show');
      expect(screen.queryByRole('combobox', { name: 'Applies to' })).not.toBeInTheDocument();
      expect(within(dialog()).getByText('B2B only')).toBeInTheDocument();
    });

    it('SC-09: hides a B2B channel from the register for a B2C brand', () => {
      mount('/channels', 'CMO', { brandId: b2c.id });
      expect(screen.queryByText('Trade shows')).not.toBeInTheDocument();
      expect(screen.getByText('Retail media', { selector: 'button' })).toBeInTheDocument();
    });

    it('exports the rows in scope', () => {
      mount('/channels', 'CMO', { brandId: b2c.id });
      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0];
      expect(rows.map((r: Record<string, string>) => r.Name)).not.toContain('Trade shows');
      expect(rows[0]).toHaveProperty('PESO class');
    });

    it('does not let a role edit a channel it does not own', () => {
      mount('/channels', 'Executive');
      expect(screen.queryByRole('button', { name: 'Add channel' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Classify ${unclassified.name}` })).not.toBeInTheDocument();
    });

    it('a channel lead edits their own channel once they own it', () => {
      const lead = db.stakeholders.find((s) => s.role === 'PR Manager')!;
      mount('/channels', 'PR Manager');
      expect(screen.queryByRole('button', { name: `Classify ${unclassified.name}` })).not.toBeInTheDocument();
      act(() => view.channels.updateIn(unclassified.id, { ownerStakeholderId: lead.id }));
      click(`Classify ${unclassified.name}`);
      pick('PESO class', 'Earned');
      click('Save channel');
      expect(view.channels.records.find((c) => c.id === unclassified.id)?.peso).toBe('Earned');
    });

    /* CHAN-002 changed this: a channel lead whose plan money is masked (the PR Manager)
       used to place lines on the channel they own. A role that reads the money masked now
       never gets an edit form, owner or not. */
    it('in the planner, a channel lead who reads the money masked places nothing, even on their own channel', () => {
      const lead = db.stakeholders.find((s) => s.role === 'PR Manager')!;
      const brand = lead.brandIds[0];
      const own = selectableChannels(creative.channels, modelOf(brand))[0];
      const first = planRows(market.targetSegments, brand, modelOf(brand))[0];
      mount(`/channels?tab=planner&brand=${brand}`, 'PR Manager');
      const add = `Add channel to ${first.name}, Awareness`;
      expect(screen.queryByRole('button', { name: add })).not.toBeInTheDocument();
      act(() => view.channels.updateIn(own.id, { ownerStakeholderId: lead.id }));
      expect(screen.queryByRole('button', { name: add })).not.toBeInTheDocument();
    });
  });

  describe('FR-5.1.01 with the planner', () => {
    it('does not offer the unclassified channel until the register classifies it', () => {
      const brand = db.brands[0].id;
      mount(`/channels?tab=planner&brand=${brand}`);
      const row0 = planRows(market.targetSegments, brand, modelOf(brand))[0];
      click(`Add channel to ${row0.name}, Awareness`);
      expect(options('Channel').join()).not.toContain(unclassified.name);
      expect(within(dialog()).getByText(new RegExp(`no PESO class: ${unclassified.name}`))).toBeInTheDocument();
      click('Cancel');

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Register' }), { button: 0 });
      click(`Classify ${unclassified.name}`);
      pick('PESO class', 'Shared');
      click('Save channel');
      expect(view.channels.records.find((c) => c.id === unclassified.id)?.peso).toBe('Shared');
      expect(within(row('channels-register', unclassified.id)).getByText('Yes')).toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mix planner' }), { button: 0 });
      click(`Add channel to ${row0.name}, Awareness`);
      expect(options('Channel').join()).toContain(unclassified.name);
    });

    it('stops a channel in a plan losing its class', () => {
      const used = seed.lines[0].channelId;
      const name = creative.channels.find((c) => c.id === used)!.name;
      mount('/channels');
      click(name);
      pick('PESO class', 'Not classified');
      click('Save channel');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('must keep a PESO class');
      expect(view.channels.records.find((c) => c.id === used)?.peso).not.toBe('');
    });
  });

  describe('SC-09 in the planner', () => {
    const openPicker = (brandId: string) => {
      mount(`/channels?tab=planner&brand=${brandId}`);
      const first = planRows(market.targetSegments, brandId, modelOf(brandId))[0];
      click(`Add channel to ${first.name}, Awareness`);
      return options('Channel').join();
    };

    it('a B2C brand cannot select a trade show', () => {
      const offered = openPicker(b2c.id);
      expect(offered).not.toContain('Trade shows');
      expect(offered).toContain('Retail media');
    });

    it('a B2B brand can select a trade show, and not retail media', () => {
      const offered = openPicker(b2b.id);
      expect(offered).toContain('Trade shows');
      expect(offered).not.toContain('Retail media');
    });
  });

  describe('FR-5.1.02 mix planner', () => {
    const brand = db.brands[1].id;
    const path = `/channels?tab=planner&brand=${brand}`;

    it('draws a row for each segment and a column for each stage, and it balances', () => {
      mount(path);
      for (const segment of planRows(market.targetSegments, brand, modelOf(brand))) {
        expect(screen.getByTestId(`mix-row-${segment.id}`)).toBeInTheDocument();
      }
      for (const name of ['Awareness', 'Consideration', 'Conversion', 'Loyalty']) {
        expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
      }
      expectBalanced();
    });

    it('reads segments live: one added in M3.2 appears, and takes a budget', () => {
      mount(path);
      const before = money('mix-budget-total');
      act(() => {
        view.segments.createIn({
          ...market.targetSegments[0],
          id: 'TSG-900',
          name: 'Newly added segment',
          brandIds: [brand],
          applies: 'both',
          isTarget: false,
        });
      });
      expect(within(screen.getByTestId('mix-row-TSG-900')).getByText('No budget set')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add channel to Newly added segment, Awareness' })).not.toBeInTheDocument();

      click('Set budget for Newly added segment');
      type('Budget', '75000');
      click('Save budget');
      expect(money('mix-row-budget-TSG-900')).toBe(75_000);
      expect(money('mix-unallocated')).toBe(75_000);
      expect(money('mix-budget-total')).toBe(before + 75_000);
      expectBalanced();
    });

    it('recalculates shares and totals as a weight is typed, and saves on leaving the field', () => {
      mount(path);
      const open = firstChip(brand, (l) => l.status === 'Draft' && canReceiveBudget(l) && l.stage === 'awareness');
      const sibling = seed.lines.find(
        (l) => l.segmentId === open.segmentId && l.brandId === brand && l.id !== open.id && l.status === 'Draft' && canReceiveBudget(l),
      )!;
      const before = screen.getByTestId(`mix-share-${open.id}`).textContent;
      const sideBefore = screen.getByTestId(`mix-share-${sibling.id}`).textContent;
      const input = within(screen.getByTestId(`mix-chip-${open.id}`)).getByLabelText(/^Weight for/);

      fireEvent.change(input, { target: { value: String(open.weight * 5) } });
      expect(screen.getByTestId(`mix-share-${open.id}`).textContent).not.toBe(before);
      expect(screen.getByTestId(`mix-share-${sibling.id}`).textContent).not.toBe(sideBefore);
      expectBalanced();
      expect(view.lines.records.find((l) => l.id === open.id)?.weight).toBe(open.weight);

      fireEvent.blur(input);
      const saved = view.lines.records.find((l) => l.id === open.id)!;
      expect(saved.weight).toBe(open.weight * 5);
      expect(saved.budget).toBeGreaterThan(open.budget);
      expectBalanced();
      /* The store itself stays exact, which is what M7.3 reads. */
      const budgets = seed.segmentBudgets;
      expect(budgetPatches(view.lines.records, budgets)).toEqual([]);
    });

    it('does not save a weight that is not a whole number, and says so at the field', () => {
      mount(path);
      const open = firstChip(brand, (l) => l.status === 'Draft' && canReceiveBudget(l));
      const chip = within(screen.getByTestId(`mix-chip-${open.id}`));
      const input = chip.getByLabelText(/^Weight for/);
      fireEvent.change(input, { target: { value: '1.5' } });
      fireEvent.blur(input);
      expect(chip.getByText('Enter a whole number above zero.')).toBeInTheDocument();
      expect(input).toHaveValue('1.5');
      expect(view.lines.records.find((l) => l.id === open.id)?.weight).toBe(open.weight);
    });

    it('an approved line holds its amount when a neighbour moves', () => {
      mount(path);
      const held0 = seed.lines.find((l) => l.brandId === brand && l.status === 'Approved')!;
      const open = seed.lines.find(
        (l) => l.brandId === brand && l.segmentId === held0.segmentId && l.status === 'Draft' && canReceiveBudget(l),
      )!;
      const input = within(screen.getByTestId(`mix-chip-${open.id}`)).getByLabelText(/^Weight for/);
      fireEvent.change(input, { target: { value: '99' } });
      fireEvent.blur(input);
      expect(view.lines.records.find((l) => l.id === held0.id)?.budget).toBe(held0.budget);
      expect(within(screen.getByTestId(`mix-chip-${held0.id}`)).queryByLabelText(/^Weight for/)).not.toBeInTheDocument();
      expectBalanced();
    });

    it('changes a segment budget, moves the lines with it, and stays balanced', () => {
      mount(path);
      const segment = planRows(market.targetSegments, brand, modelOf(brand))[0];
      const budget = seed.segmentBudgets.find((b) => b.brandId === brand && b.segmentId === segment.id)!;
      click(`Change budget for ${segment.name}`);
      type('Budget', String(budget.total + 50_000));
      click('Save budget');
      expect(money(`mix-row-budget-${segment.id}`)).toBe(budget.total + 50_000);
      expectBalanced();
    });

    it('refuses a segment budget below what its approved lines hold', () => {
      mount(path);
      const segment = planRows(market.targetSegments, brand, modelOf(brand))[0];
      click(`Change budget for ${segment.name}`);
      type('Budget', '100');
      click('Save budget');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Reopen one to go lower');
      expect(within(dialog()).getByLabelText('Budget')).toHaveValue('100');
    });

    it('sets the mix per persona, and the persona view balances too', () => {
      const personaLine = firstChip(brand, (l) => l.personaId !== '');
      const name = db.customerPersonas.find((p) => p.id === personaLine.personaId)!.name;
      mount(path);
      pick('Persona mix', name);
      expect(screen.getByText(new RegExp(`Showing the lines set for ${name}`))).toBeInTheDocument();
      expect(screen.getByTestId(`mix-chip-${personaLine.id}`)).toBeInTheDocument();
      const shared = firstChip(brand, (l) => l.personaId === '');
      expect(screen.queryByTestId(`mix-chip-${shared.id}`)).not.toBeInTheDocument();
      expectBalanced();
    });

    it('a new line in a persona view is set for that persona', () => {
      const personaLine = firstChip(brand, (l) => l.personaId !== '');
      const name = db.customerPersonas.find((p) => p.id === personaLine.personaId)!.name;
      const segment = market.targetSegments.find((s) => s.id === personaLine.segmentId)!;
      mount(path);
      pick('Persona mix', name);
      click(`Add channel to ${segment.name}, Loyalty`);
      fillNewLine(/Podcast/, { reviewDate: '2026-11-30' });
      click('Save line');
      expect(view.lines.records.find((l) => l.hypothesis === 'Worth a test.')).toMatchObject({
        personaId: personaLine.personaId,
        stage: 'loyalty',
      });
      expectBalanced();
    });
  });

  describe('FR-5.1.03 success criteria', () => {
    const brand = db.brands[0].id;
    const path = `/channels?tab=planner&brand=${brand}`;
    const segment = () => planRows(market.targetSegments, brand, modelOf(brand))[0];

    it('shows the seeded line as receiving nothing, and saving it without a date is blocked', () => {
      const blocked = blockedOf(brand);
      mount(path);
      const chip = within(screen.getByTestId(`mix-chip-${blocked.id}`));
      expect(chip.getByText('No budget: set a review date')).toBeInTheDocument();
      fireEvent.click(chip.getByRole('button'));
      click('Save line');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Set a review date.');
      expect(view.lines.records.find((l) => l.id === blocked.id)).toEqual(blocked);
    });

    it('funds the line once the review date is set, and the plan still balances', () => {
      const blocked = blockedOf(brand);
      mount(path);
      fireEvent.click(within(screen.getByTestId(`mix-chip-${blocked.id}`)).getByRole('button'));
      type('Review date', '2026-10-30');
      click('Save line');
      const saved = view.lines.records.find((l) => l.id === blocked.id)!;
      expect(saved.reviewDate).toBe('2026-10-30');
      expect(saved.budget).toBeGreaterThan(0);
      expect(within(screen.getByTestId(`mix-chip-${blocked.id}`)).queryByText(/^No budget/)).not.toBeInTheDocument();
      expectBalanced();
    });

    it('blocks a new line with no review date, keeps what was entered, and saves nothing', () => {
      mount(path);
      const before = view.lines.records.length;
      click(`Add channel to ${segment().name}, Awareness`);
      fillNewLine(/Podcast/);
      expect(screen.getByTestId('line-preview')).toHaveTextContent('No budget yet');
      click('Save line');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Set a review date.');
      expect(within(dialog()).getByLabelText('Hypothesis')).toHaveValue('Worth a test.');
      expect(view.lines.records).toHaveLength(before);
    });

    it('blocks a new line with no hypothesis or criterion', () => {
      mount(path);
      click(`Add channel to ${segment().name}, Awareness`);
      click('Save line');
      const alert = within(dialog()).getByRole('alert');
      expect(alert).toHaveTextContent('Enter a hypothesis.');
      expect(alert).toHaveTextContent('Choose measure 1.');
      expect(alert).toHaveTextContent('Enter target 1 above zero.');
    });

    it('previews the share, then saves a complete line into the cell', () => {
      mount(path);
      click(`Add channel to ${segment().name}, Awareness`);
      fillNewLine(/Podcast/, { reviewDate: '2026-11-30' });
      expect(screen.getByTestId('line-preview')).toHaveTextContent(/Share of segment budget: \d+\.\d%/);
      click('Save line');
      const saved = view.lines.records.find((l) => l.hypothesis === 'Worth a test.')!;
      expect(saved).toMatchObject({ brandId: brand, stage: 'awareness', status: 'Draft' });
      expect(saved.budget).toBeGreaterThan(0);
      expect(within(screen.getByTestId(`mix-cell-${segment().id}-awareness`)).getByTestId(`mix-chip-${saved.id}`)).toBeInTheDocument();
      expectBalanced();
    });

    it('asks before removing a line, and returns its budget to the segment', () => {
      const open = firstChip(brand, (l) => l.status === 'Draft' && canReceiveBudget(l) && l.personaId !== '');
      mount(path);
      fireEvent.click(within(screen.getByTestId(`mix-chip-${open.id}`)).getAllByRole('button')[0]);
      click('Remove line');
      expect(screen.getByText('Remove this channel line?')).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove line' }));
      expect(view.lines.records.find((l) => l.id === open.id)).toBeUndefined();
      expectBalanced();
    });

    it('lists the lines with sort, state filter and CSV', () => {
      const blocked = blockedOf(brand);
      mount(`/channels?tab=lines&brand=${brand}`);
      expect(within(row('channels-lines', blocked.id)).getByText('Blocked')).toBeInTheDocument();
      expect(within(row('channels-lines', blocked.id)).getByText('Not set')).toBeInTheDocument();
      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0];
      expect(rows).toHaveLength(seed.lines.filter((l) => l.brandId === brand).length);
    });
  });

  describe('FR-5.1.04 budget split', () => {
    const brand = db.brands[0].id;
    const path = `/channels?tab=split&brand=${brand}`;
    const plan = planOf('default', brand);
    const over = plan.budgetRows.find((r) => r.reserve === 'Needs approver')!;
    const within0 = plan.budgetRows.find((r) => r.reserve === 'Within limit')!;
    const overLine = plan.lines.find((l) => l.channelId === over.id && canReceiveBudget(l))!;

    it('shows a stacked bar per channel, with the three parts in the legend and the table', () => {
      const { container } = mount(path);
      expect(screen.getByRole('img', { name: /Stacked bar/ })).toBeInTheDocument();
      expect(container.querySelectorAll('.recharts-bar').length).toBe(3);
      expect(container.querySelector('.recharts-legend-wrapper')).toHaveTextContent('Test reserve');
      expect(within(row('channels-split', over.id)).getByText('Needs approver')).toBeInTheDocument();
    });

    it('warns on a channel above the reserve limit, and names the approver', () => {
      mount(path);
      expect(screen.getByTestId('split-limit-warning')).toHaveTextContent(over.channelName);
      const cmo = db.stakeholders.find((s) => s.role === 'CMO')!;
      expect(within(row('channels-split', over.id)).getByText(`Needed: ${cmo.name}`)).toBeInTheDocument();
      expect(within(row('channels-split', within0.id)).getByText('Not needed')).toBeInTheDocument();
    });

    it('the warning also shows on the planner', () => {
      mount(`/channels?tab=planner&brand=${brand}`);
      expect(screen.getByTestId('planner-limit-warning')).toHaveTextContent(over.channelName);
    });

    it('warns in the line form when a new line would leave the channel above the limit', () => {
      const segment = planRows(market.targetSegments, brand, modelOf(brand))[0];
      mount(`/channels?tab=planner&brand=${brand}`);
      click(`Add channel to ${segment.name}, Loyalty`);
      fillNewLine(new RegExp(over.channelName), { reviewDate: '2026-11-30' });
      expect(screen.getByTestId('line-limit-warning')).toHaveTextContent('needs an approver');
    });

    it('blocks approving a line above the limit until the channel budget is approved', () => {
      mount(`/channels?tab=planner&brand=${brand}`);
      fireEvent.click(within(screen.getByTestId(`mix-chip-${overLine.id}`)).getAllByRole('button')[0]);
      expect(screen.getByTestId('approval-blockers')).toHaveTextContent('needs an approver');
      const approve = within(dialog()).getByRole('button', { name: 'Approve line' });
      expect(approve).toBeDisabled();
      fireEvent.click(approve);
      expect(view.lines.records.find((l) => l.id === overLine.id)?.status).toBe('Draft');
    });

    it('lets the approver sign, after which the line can be approved', () => {
      mount(path);
      click(`Approve budget for ${over.channelName}`);
      /* CHAN-001: signing above the limit asks for a reason first. */
      type('Reason', 'Launch quarter');
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Approve budget' }));
      expect(within(row('channels-split', over.id)).getByText('Approved above limit')).toBeInTheDocument();
      expect(view.signoffs.find((s) => s.channelId === over.id)).toMatchObject({ brandId: brand, approvedAmount: over.budget });
      expect(screen.queryByTestId('split-limit-warning')).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mix planner' }), { button: 0 });
      fireEvent.click(within(screen.getByTestId(`mix-chip-${overLine.id}`)).getAllByRole('button')[0]);
      click('Approve line');
      const saved = view.lines.records.find((l) => l.id === overLine.id)!;
      expect(saved.status).toBe('Approved');
      expect(approvedMaximum(view.lines.records, brand, over.id)).toBeGreaterThanOrEqual(saved.budget);
    });

    it('a lower limit puts a channel above it, and the warning appears live', () => {
      mount(path);
      type(`Reserve limit (${edb.brandProfiles.find((b) => b.brandId === brand)?.reportingCurrency})`, String(within0.budget - 100));
      click('Save limit');
      /* CHAN-009: a change is confirmed before it is saved. */
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Change limit' }));
      expect(screen.getByTestId('split-limit-warning')).toHaveTextContent(within0.channelName);
    });

    it('refuses a split that does not add up, then saves one that does', () => {
      mount(path);
      click(`Edit split for ${within0.channelName}`);
      type('Brand %', '10');
      type('Performance %', '10');
      type('Test reserve %', '10');
      click('Save split');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('add up to 30%');
      expect(view.splits.find((s) => s.brandId === brand && s.channelId === within0.id)?.brandPct).toBe(within0.brandPct);
      type('Brand %', '80');
      click('Save split');
      expect(view.splits.find((s) => s.brandId === brand && s.channelId === within0.id)).toMatchObject({
        brandPct: 80, performancePct: 10, testPct: 10,
      });
    });

    it('a Campaign Manager sees the warning but cannot approve', () => {
      mount(`/channels?tab=split&brand=${held.id}`, 'Campaign Manager');
      expect(screen.getByTestId('split-limit-warning')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Approve budget/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save limit' })).not.toBeInTheDocument();
    });

    it('the finance partner reviews and edits nothing', () => {
      mount(path, 'Executive');
      expect(screen.queryByRole('button', { name: /^Edit split/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Approve budget/ })).not.toBeInTheDocument();
      click(`Mark ${over.channelName} as reviewed`);
      expect(within(row('channels-split', over.id)).getByText('Reviewed')).toBeInTheDocument();
    });
  });

  describe('FR-5.1.05 mix comparison', () => {
    const brand = db.brands[0].id;
    const path = `/channels?tab=comparison&brand=${brand}`;
    const plan = planOf('default', brand);
    const topId = plan.budgetRows[0].id;

    const cells = () =>
      within(row('channels-comparison', topId))
        .getAllByRole('cell')
        .map((c) => c.textContent);

    it('shows reach, cost per reached target and share for the three columns, with governed tiles', () => {
      mount(path);
      const tiles = within(screen.getByTestId('comparison-tiles'));
      expect(screen.getAllByTestId('governed-tile')).toHaveLength(3);
      expect(tiles.getAllByText('Reach').length).toBeGreaterThan(0);
      expect(tiles.getAllByText('Cost per reached target').length).toBeGreaterThan(0);
      expect(tiles.getAllByText('Largest channel share').length).toBeGreaterThan(0);
      expect(tiles.getAllByText(/Seeded period facts/).length).toBe(3);
      expect(cells()).toHaveLength(10);
    });

    it('switching the period updates all three measures in the same view', () => {
      mount(path);
      const before = cells();
      const tilesBefore = screen.getByTestId('comparison-tiles').textContent;
      pick('Compare with', COMPARISON_PERIODS[2].label);
      const after = cells();
      /* Columns: channel, then reach, cost and share, each as current, comparison, plan. */
      for (const comparisonColumn of [2, 5, 8]) expect(after[comparisonColumn]).not.toBe(before[comparisonColumn]);
      for (const steady of [1, 3, 4, 6, 7, 9]) expect(after[steady]).toBe(before[steady]);
      expect(screen.getByTestId('comparison-tiles').textContent).not.toBe(tilesBefore);
      expect(screen.getByTestId('comparison-tiles')).toHaveTextContent(`against ${COMPARISON_PERIODS[2].label}`);
    });

    it('the plan column follows the live lines', () => {
      mount(path);
      const before = cells();
      const open = plan.lines.find((l) => l.channelId !== topId && l.status === 'Draft' && canReceiveBudget(l))!;
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mix planner' }), { button: 0 });
      const input = within(screen.getByTestId(`mix-chip-${open.id}`)).getByLabelText(/^Weight for/);
      fireEvent.change(input, { target: { value: '500' } });
      fireEvent.blur(input);
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Mix comparison' }), { button: 0 });
      expect(cells()[9]).not.toBe(before[9]);
    });
  });

  describe('SC-04 brand isolation', () => {
    it('never shows a brand the user is not assigned', () => {
      mount('/channels?tab=planner', 'Campaign Manager');
      expect(options('Plan for brand').sort()).toEqual(
        manager.brandIds.map((id) => db.brands.find((b) => b.id === id)!.name).sort(),
      );
    });

    it('ignores a link to an unassigned brand', () => {
      mount(`/channels?tab=split&brand=${missed.id}`, 'Campaign Manager');
      expect(screen.getByRole('combobox', { name: 'Plan for brand' })).not.toHaveTextContent(missed.name);
    });

    it('stays on an assigned brand when the scope is pointed at an unassigned one (FR-X4.03)', () => {
      mount('/channels?tab=split', 'Campaign Manager', { brandId: missed.id });
      expect(screen.getByRole('combobox', { name: 'Plan for brand' })).not.toHaveTextContent(missed.name);
    });

    it('the register still shows, because channel accounts are shared', () => {
      mount('/channels', 'Campaign Manager', { brandId: missed.id });
      expect(screen.getAllByTestId('channels-register-row').length).toBeGreaterThan(0);
    });

    it('line counts on the register leave out brands the user does not hold', () => {
      mount('/channels', 'Campaign Manager');
      const channelId = seed.lines[0].channelId;
      const count = seed.lines.filter((l) => l.channelId === channelId && manager.brandIds.includes(l.brandId)).length;
      const cells = within(row('channels-register', channelId)).getAllByRole('cell');
      expect(cells.map((c) => c.textContent)).toContain(String(count));
    });
  });

  it('every write reaches the audit trail', () => {
    const brand = db.brands[0].id;
    const blocked = blockedOf(brand);
    mount(`/channels?tab=planner&brand=${brand}`);
    fireEvent.click(within(screen.getByTestId(`mix-chip-${blocked.id}`)).getByRole('button'));
    type('Review date', '2026-10-30');
    click('Save line');
    expect(view.lines.audit.some((a) => a.recordId === blocked.id)).toBe(true);
  });
});
