/**
 * M3.2 Segmentation, Targeting, and Positioning: each FR's acceptance check,
 * proved on every pack, then again through the mounted page where the check is a
 * block or a live update.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import {
  BRAND_COLLECTIONS,
  SEGMENT_CRITERIA,
  getBrandMarketSeed,
  type Positioning,
  type TargetSegment,
} from '@/data/enterprise/brandMarket';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { getCustomerDataSeed, type Individual } from '@/data/enterprise/customerData';
import { getEnterpriseDB } from '@/data/enterprise';
import { getResearchSeed } from '@/data/enterprise/research';
import {
  B2B_BASES,
  B2C_BASES,
  BRAND_STRATEGIST_ROLE,
  CONCEPT_TEST_PASS_PCT,
  DEFAULT_WEIGHTS,
  INSIGHTS_ANALYST_ROLE,
  MAX_TARGETS,
  MISSING_PROOF,
  STP_COLLECTIONS,
  STRATEGY_LEAD_ROLES,
  TARGET_APPROVER_ROLE,
  appliesOf,
  approvalBlockers,
  assertStpLinks,
  basesFor,
  brandFamily,
  canAddSegment,
  canApprovePositioning,
  canApproveTargets,
  canEditMapAxes,
  canEditPositioning,
  canEditSegment,
  canRunScoring,
  clampWeight,
  computeSegmentSize,
  conceptTestFrom,
  defaultPoint,
  draftFromPositioning,
  draftFromSegment,
  emptyPositioningDraft,
  emptySegmentDraft,
  exampleRule,
  getStpSeed,
  hasErrors,
  latestTargetApproval,
  nudgePoint,
  offeredProof,
  parseRule,
  pointFor,
  pointFromPixels,
  positioningInScope,
  positioningSentence,
  proofLinkProblem,
  rankSegments,
  ranksById,
  segmentFieldsFromDraft,
  segmentInScope,
  segmentScore,
  sendToTestBlockers,
  simulatedResult,
  sizeWarning,
  statusAfterEdit,
  statusAfterResult,
  stpTiles,
  targetApprovalBlockers,
  targetApprovalState,
  targetCountNote,
  targetToggleBlock,
  testStateOf,
  testsOf,
  validProofCount,
  validateAxes,
  validatePositioningDraft,
  validateSegmentDraft,
  validateWeights,
  weightShare,
  type ConceptTest,
  type CriterionWeights,
  type PositioningMap,
  type ScoringModel,
  type SegmentDetail,
  type SizingContext,
  type TargetApproval,
} from '@/data/enterprise/stp';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import StpPage from '@/pages/StpPage';
import { useCollection, useAuditRecords } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
type Pack = (typeof PACKS)[number];

function sizingFor(pack: Pack): SizingContext {
  const customer = getCustomerDataSeed(pack);
  return {
    individuals: customer.individuals,
    relationships: customer.relationships,
    accounts: getAccountsSeed(pack).accounts,
    db: getPackDB(pack),
  };
}

const proofFor = (pack: Pack, tests: ConceptTest[] = []) => ({ insights: getResearchSeed(pack).insights, tests });

const seg = (id: string, name: string, score: Partial<TargetSegment['scores']> = {}): TargetSegment => ({
  id,
  segmentId: '',
  name,
  brandIds: [],
  applies: 'both',
  rule: '',
  scores: { size: 5, growth: 5, margin: 5, competition: 5, fit: 5, ...score },
  personaIds: ['PER-001'],
  isTarget: false,
});

const returned = (id: string, positioningId: string, outcome: 'Passed' | 'Failed'): ConceptTest => ({
  ...conceptTestFrom({ id: positioningId, brandId: 'B', target: 't', category: 'c', benefit: 'b', proof: '' }, [], 'STK-001'),
  id,
  ...simulatedResult({ id }, outcome),
});

describe.each(PACKS)('M3.2 seed on the %s pack', (pack) => {
  const seed = getStpSeed(pack);
  const market = getBrandMarketSeed(pack);
  const db = getPackDB(pack);
  const insights = getResearchSeed(pack).insights;

  it('has no dangling links and is memoised', () => {
    expect(assertStpLinks(seed, market)).toEqual([]);
    expect(getStpSeed(pack)).toBe(seed);
  });

  it('FR-3.2.01: every segment gets a score and a unique rank from the seeded weights', () => {
    const ranked = rankSegments(market.targetSegments, seed.scoring[0].weights);
    expect(ranked).toHaveLength(market.targetSegments.length);
    expect(ranked.map((r) => r.rank)).toEqual(ranked.map((_, index) => index + 1));
    for (let i = 1; i < ranked.length; i += 1) expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
  });

  it('FR-3.2.01: moving the weights really can re-rank this pack', () => {
    const orders = SEGMENT_CRITERIA.map((criterion) => {
      const weights = { size: 0, growth: 0, margin: 0, competition: 0, fit: 0, [criterion]: 100 } as CriterionWeights;
      return rankSegments(market.targetSegments, weights).map((r) => r.id).join();
    });
    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  it('FR-3.2.02: every segment has a description and a legal type for its model', () => {
    for (const segment of market.targetSegments) {
      const detail = seed.segmentDetails.find((d) => d.id === segment.id) as SegmentDetail;
      expect(detail.description.length, segment.id).toBeGreaterThan(0);
      expect(basesFor(segment.applies), segment.id).toContain(detail.basis);
    }
  });

  it('FR-3.2.02: every seeded segment reports a size and says where it came from', () => {
    for (const segment of market.targetSegments) {
      const size = computeSegmentSize(segment, sizingFor(pack));
      expect(size.count, segment.id).toBeGreaterThan(0);
      expect(['Computed', 'Seed estimate'], segment.id).toContain(size.source);
    }
  });

  it('FR-3.2.02: an example rule for each type is readable and finds people', () => {
    for (const basis of [...B2B_BASES, ...B2C_BASES]) {
      const rule = exampleRule(basis, sizingFor(pack));
      expect(parseRule(rule).readable, rule).toBe(true);
      expect(computeSegmentSize({ rule, segmentId: '', brandIds: [] }, sizingFor(pack)).count, rule).toBeGreaterThan(0);
    }
  });

  it('FR-3.2.02: a region that does not exist returns zero profiles and warns', () => {
    const size = computeSegmentSize({ rule: "region = 'Nowhere'", segmentId: '', brandIds: [] }, sizingFor(pack));
    expect(size).toMatchObject({ count: 0, source: 'Computed' });
    expect(sizeWarning(size)).toMatch(/zero profiles/);
  });

  it('FR-3.2.03: the seeded targets are approved and within the range', () => {
    expect(targetApprovalState(market.targetSegments, seed.targetApprovals)).toBe('Approved');
    expect(targetApprovalBlockers(market.targetSegments)).toEqual([]);
  });

  it('FR-3.2.03: the map holds a point for every positioning', () => {
    for (const positioning of market.positionings) {
      expect(seed.maps[0].points[positioning.id], positioning.id).toBeDefined();
    }
  });

  it('FR-3.2.04: the positioning with no proof is blocked, and it has an insight to link', () => {
    const [bare] = market.positionings.filter((p) => p.proofLinks.length === 0);
    expect(bare.status).not.toBe('Approved');
    expect(approvalBlockers(bare, bare.id, proofFor(pack))).toContain(MISSING_PROOF);
    const offers = offeredProof(bare, insights, [], db.brands);
    expect(offers.length, 'a dead end with nothing to link').toBeGreaterThan(0);
    expect(offers.every((o) => o.link.kind === 'insight')).toBe(true);
  });

  it('FR-3.2.04: every approved positioning holds real proof', () => {
    for (const positioning of market.positionings.filter((p) => p.status === 'Approved')) {
      expect(validProofCount(positioning, proofFor(pack)), positioning.id).toBeGreaterThan(0);
    }
  });

  it('FR-3.2.05: seeds one simulated test awaiting its result, on a live record', () => {
    expect(seed.conceptTests).toHaveLength(1);
    const [test] = seed.conceptTests;
    expect(test).toMatchObject({ simulated: true, status: 'Awaiting result' });
    expect(test.outcome).toBeUndefined();
    const positioning = market.positionings.find((p) => p.id === test.positioningId) as Positioning;
    expect(positioning.status).toBe('Draft');
    expect(test.statement).toBe(positioningSentence(positioning));
    expect(test.personaIds.length).toBeGreaterThan(0);
  });

  it('records read in the language of the pack', () => {
    const named = seed.segmentDetails.find((d, index) => market.targetSegments[index].brandIds.length > 0) as SegmentDetail;
    const segment = market.targetSegments.find((s) => s.id === named.id) as TargetSegment;
    const brand = db.brands.find((b) => b.id === segment.brandIds[0]);
    expect(named.description).toContain(brand?.name);
  });
});

describe('M3.2 rules', () => {
  describe('FR-3.2.01 scoring', () => {
    it('weights a score as a share of the total, so the scale does not matter', () => {
      const scores = { size: 10, growth: 0, margin: 0, competition: 0, fit: 0 };
      expect(segmentScore(scores, { ...DEFAULT_WEIGHTS })).toBeCloseTo(2.5);
      const doubled = Object.fromEntries(SEGMENT_CRITERIA.map((c) => [c, DEFAULT_WEIGHTS[c] * 2])) as CriterionWeights;
      expect(segmentScore(scores, doubled)).toBeCloseTo(2.5);
      expect(weightShare(DEFAULT_WEIGHTS, 'size')).toBeCloseTo(25);
    });

    it('rewards a high competition score, because higher is always better', () => {
      const weights = { size: 0, growth: 0, margin: 0, competition: 100, fit: 0 };
      const ranked = rankSegments([seg('A', 'Crowded', { competition: 1 }), seg('B', 'Open', { competition: 9 })], weights);
      expect(ranked[0].segment.name).toBe('Open');
    });

    it('breaks a tie on the name, whatever order the list arrives in', () => {
      const [a, b] = [seg('A', 'Beta'), seg('B', 'Alpha')];
      expect(rankSegments([a, b], DEFAULT_WEIGHTS).map((r) => r.segment.name)).toEqual(['Alpha', 'Beta']);
      expect(rankSegments([b, a], DEFAULT_WEIGHTS).map((r) => r.segment.name)).toEqual(['Alpha', 'Beta']);
    });

    it('acceptance: the same weights give the same ranks after they pass through storage', () => {
      const segments = getBrandMarketSeed('default').targetSegments;
      const preview: CriterionWeights = { size: 7, growth: 33, margin: 11, competition: 29, fit: 3 };
      const saved = JSON.parse(JSON.stringify(preview)) as CriterionWeights;
      expect(ranksById(rankSegments(segments, saved))).toEqual(ranksById(rankSegments(segments, preview)));
    });

    it('keeps weights whole, so a preview cannot differ from a save by rounding', () => {
      expect(clampWeight(33.4)).toBe(33);
      expect(clampWeight(-5)).toBe(0);
      expect(clampWeight(400)).toBe(100);
      expect(clampWeight(Number.NaN)).toBe(0);
    });

    it('refuses a model with no weight at all', () => {
      expect(hasErrors(validateWeights({ size: 0, growth: 0, margin: 0, competition: 0, fit: 0 }))).toBe(true);
      expect(hasErrors(validateWeights(DEFAULT_WEIGHTS))).toBe(false);
    });
  });

  describe('FR-3.2.02 the rule parser', () => {
    it('reads AND, OR, IN, NOT IN, BETWEEN and comparisons', () => {
      expect(parseRule("region = 'EMEA' AND lifecycle_stage IN ('Customer', 'Advocate')")).toEqual({
        readable: true,
        groups: [[
          { field: 'region', op: '=', values: ['EMEA'] },
          { field: 'lifecycle_stage', op: 'IN', values: ['Customer', 'Advocate'] },
        ]],
      });
      expect(parseRule("region = EMEA OR region != APAC AND employees >= 100").readable).toBe(true);
      expect(parseRule("employees BETWEEN 10 AND 5000 AND region = 'EMEA'")).toMatchObject({
        groups: [[{ op: 'BETWEEN', values: ['10', '5000'] }, { field: 'region' }]],
      });
      expect(parseRule("lifecycle_stage NOT IN (Lead, MQL)").readable).toBe(true);
    });

    it('says why a rule cannot be read, and rejects the seeded free-form rules', () => {
      expect(parseRule("device_brand = 'Volt'")).toEqual({ readable: false, reason: '"device_brand" is not a profile field' });
      expect(parseRule('')).toEqual({ readable: false, reason: 'the rule is empty' });
      expect(parseRule("clicked('volt5-preorder') within 30d").readable).toBe(false);
      expect(parseRule("region = 'APAC' AND city IN 5g_rollout_list").readable).toBe(false);
      expect(parseRule('employees >= many')).toEqual({ readable: false, reason: 'employees needs a number' });
      expect(parseRule("region > 'A'")).toEqual({ readable: false, reason: 'region only takes = and !=' });
      expect(parseRule('region =')).toEqual({ readable: false, reason: 'a value is missing' });
      expect(parseRule("region = 'EMEA' trailing").readable).toBe(false);
      expect(parseRule('in_household = maybe').readable).toBe(false);
    });
  });

  describe('FR-3.2.02 computed size', () => {
    const ctx = sizingFor('default');
    const size = (rule: string, brandIds: string[] = []) => computeSegmentSize({ rule, segmentId: '', brandIds }, ctx);
    const everyone = "first_seen >= '2000-01-01'";

    it('counts live people by region code or name, in any case', () => {
      const expected = ctx.individuals.filter((p) => p.regionId === 'REG-EMEA').length;
      expect(expected).toBeGreaterThan(0);
      expect(size("region = 'EMEA'").count).toBe(expected);
      expect(size("region = 'emea'").count).toBe(expected);
      expect(size("region = 'REG-EMEA'").count).toBe(expected);
      expect(size("region = 'Europe, Middle East & Africa'").count).toBe(expected);
    });

    it('counts a person with two relationships once', () => {
      const holders = new Map<string, number>();
      for (const r of ctx.relationships) holders.set(r.individualId, (holders.get(r.individualId) ?? 0) + 1);
      expect([...holders.values()].some((n) => n > 1)).toBe(true);
      expect(size(everyone).count).toBe(ctx.individuals.length);
      expect(ctx.relationships.length).toBeGreaterThan(ctx.individuals.length);
    });

    it('never counts an erased profile', () => {
      const individuals: Individual[] = ctx.individuals.map((p, i) => (i === 0 ? { ...p, anonymised: true } : p));
      const after = computeSegmentSize({ rule: everyone, segmentId: '', brandIds: [] }, { ...ctx, individuals });
      expect(after.count).toBe(ctx.individuals.length - 1);
    });

    it('reads the live people it is given, so a change shows at once', () => {
      const individuals = ctx.individuals.slice(0, 10);
      expect(computeSegmentSize({ rule: everyone, segmentId: '', brandIds: [] }, { ...ctx, individuals }).count).toBe(10);
    });

    it("counts only that brand's people for a brand-specific segment (SC-04)", () => {
      const brandId = ctx.relationships[0].brandId;
      const expected = new Set(ctx.relationships.filter((r) => r.brandId === brandId).map((r) => r.individualId)).size;
      expect(size(everyone, [brandId]).count).toBe(expected);
      expect(expected).toBeLessThan(ctx.individuals.length);
    });

    it('reaches firmographic fields through the account relationship', () => {
      const { accounts } = ctx;
      const account = accounts[0];
      const onAccount = new Set(ctx.relationships.filter((r) => r.accountId === account.id).map((r) => r.individualId));
      const sameIndustry = accounts.filter((a) => a.industry === account.industry).map((a) => a.id);
      const expected = new Set(ctx.relationships.filter((r) => r.accountId && sameIndustry.includes(r.accountId)).map((r) => r.individualId));
      expect(onAccount.size).toBeGreaterThan(0);
      expect(size(`industry = '${account.industry}'`).count).toBe(expected.size);
      expect(size('employees >= 1').count).toBeGreaterThan(0);
      expect(size("account_tier = 'Tier 1'").count).toBeGreaterThan(0);
    });

    it('treats a person with no value as unknown, not as different', () => {
      const consumers = ctx.individuals.length - new Set(ctx.relationships.filter((r) => r.accountId).map((r) => r.individualId)).size;
      expect(consumers).toBeGreaterThan(0);
      const notBank = size("industry != 'No such industry'").count ?? 0;
      expect(notBank).toBe(ctx.individuals.length - consumers);
    });

    it('falls back to the seeded population for an unreadable rule, and labels it', () => {
      const [seedSegment] = ctx.db.segments;
      const result = computeSegmentSize({ rule: seedSegment.criteria, segmentId: seedSegment.id, brandIds: [] }, ctx);
      expect(result).toMatchObject({ count: seedSegment.population, source: 'Seed estimate' });
      expect(result.note).toMatch(/not machine-readable/);
    });

    it('says the seeded figure does not reflect an edit it cannot read', () => {
      const [seedSegment] = ctx.db.segments;
      const result = computeSegmentSize({ rule: "likes('cats')", segmentId: seedSegment.id, brandIds: [] }, ctx);
      expect(result.source).toBe('Seed estimate');
      expect(result.note).toMatch(/does not reflect this edit/);
    });

    it('does not pass off an unreadable new rule as zero', () => {
      const result = size("likes('cats')");
      expect(result).toMatchObject({ count: null, source: 'Unknown' });
      expect(sizeWarning(result)).toMatch(/cannot be worked out/);
    });
  });

  describe('FR-3.2.02 segment records', () => {
    const edb = getEnterpriseDB('default');
    const db = getPackDB('default');
    const brandOf = (model: string) =>
      db.brands.find((b) => edb.brandProfiles.find((p) => p.brandId === b.id)?.businessModel === model) as { id: string };

    it('makes a B2B segment firmographic and a B2C one anything else', () => {
      const b2b = appliesOf([brandOf('B2B').id], edb);
      const b2c = appliesOf([brandOf('B2C').id], edb);
      expect(b2b).toBe('B2B');
      expect(b2c).toBe('B2C');
      expect(basesFor('B2B')).toEqual(['Firmographic']);
      expect(basesFor('B2C')).toEqual(['Demographic', 'Lifestyle', 'Behavioural', 'Need-state']);
      expect(basesFor('both')).toHaveLength(5);
      expect(appliesOf([], edb)).toBe('both');
      const draft = { ...emptySegmentDraft(), name: 'N', description: 'D', rule: 'R', basis: 'Lifestyle' as const };
      expect(validateSegmentDraft(draft, [], 'B2B', false).basis).toMatch(/cannot be lifestyle/);
      expect(validateSegmentDraft(draft, [], 'B2C', false).basis).toBeUndefined();
    });

    it('holds every field the spec names, and catches each gap', () => {
      const errors = validateSegmentDraft({ ...emptySegmentDraft(), shared: false }, [{ name: 'Taken' }], 'both', true);
      expect(Object.keys(errors).sort()).toEqual(['basis', 'brandIds', 'description', 'name', 'personaIds', 'rule']);
      const named = { ...emptySegmentDraft(), name: ' taken ' };
      expect(validateSegmentDraft(named, [{ name: 'Taken' }], 'both', false).name).toMatch(/already/);
    });

    it('checks a criterion score is a whole number from 0 to 10', () => {
      const draft = { ...emptySegmentDraft(), scores: { size: '11', growth: '-1', margin: '4.5', competition: '', fit: '10' } };
      const errors = validateSegmentDraft(draft, [], 'both', false);
      expect(['size', 'growth', 'margin', 'competition'].every((c) => errors[`scores.${c}`])).toBe(true);
      expect(errors['scores.fit']).toBeUndefined();
    });

    it('round-trips a segment through its draft', () => {
      const [segment] = getBrandMarketSeed('default').targetSegments;
      const fields = segmentFieldsFromDraft(draftFromSegment(segment, undefined), segment.applies);
      expect(fields).toEqual({
        name: segment.name, rule: segment.rule, brandIds: segment.brandIds, applies: segment.applies,
        personaIds: segment.personaIds, scores: segment.scores,
      });
    });

    it('a shared segment drops its brands on save', () => {
      const draft = { ...emptySegmentDraft(), shared: true, brandIds: ['BRD-001'] };
      expect(segmentFieldsFromDraft(draft, 'both').brandIds).toEqual([]);
    });
  });

  describe('FR-3.2.03 target selection', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ ...seg(`S${i}`, `Segment ${i}`), isTarget: i < 5 }));

    it('acceptance: a sixth target is blocked, with a message', () => {
      const message = targetToggleBlock(six, 'S5', six.map((s) => s.id));
      expect(message).toMatch(new RegExp(`No more than ${MAX_TARGETS} targets`));
      expect(message).toContain('Segment 5');
    });

    it('counts every brand, not the scoped list, and says so without naming them', () => {
      const message = targetToggleBlock(six, 'S5', ['S0', 'S5']);
      expect(message).toMatch(/4 of them are outside this scope/);
      expect(message).not.toContain('Segment 1');
    });

    it('always lets a target be cleared', () => {
      expect(targetToggleBlock(six, 'S0', ['S0'])).toBeNull();
    });

    it('each target links to at least one persona', () => {
      const bare = { ...seg('X', 'Bare'), personaIds: [] };
      expect(targetToggleBlock([bare], 'X', ['X'])).toMatch(/no linked persona/);
      const target = { ...bare, isTarget: true };
      expect(targetApprovalBlockers([target, ...six.slice(0, 2).map((s) => ({ ...s, isTarget: true }))])).toEqual([
        'Bare has no linked persona.',
      ]);
    });

    it('asks for at least three', () => {
      const two = six.slice(0, 2);
      expect(targetCountNote(two)).toMatch(/at least 1 more/);
      expect(targetApprovalBlockers(two)[0]).toMatch(/Select 3 to 5 targets/);
    });

    it('an approval covers one set: any change means it needs approving again', () => {
      const approval: TargetApproval = { id: 'TAP-001', segmentIds: ['S0', 'S1', 'S2', 'S3', 'S4'], approvedOn: TODAY, approvedByStakeholderId: 'X' };
      expect(targetApprovalState(six, [])).toBe('Not approved');
      expect(targetApprovalState(six, [approval])).toBe('Approved');
      const swapped = six.map((s) => (s.id === 'S0' ? { ...s, isTarget: false } : s.id === 'S5' ? { ...s, isTarget: true } : s));
      expect(targetApprovalState(swapped, [approval])).toBe('Changed since approval');
      expect(latestTargetApproval([approval, { ...approval, id: 'TAP-002' }])?.id).toBe('TAP-002');
    });
  });

  describe('FR-3.2.03 positioning map', () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };

    it('turns a pointer position into map coordinates, with y growing upward', () => {
      expect(pointFromPixels(300, 150, rect)).toEqual({ x: 50, y: 50 });
      expect(pointFromPixels(100, 250, rect)).toEqual({ x: 0, y: 0 });
      expect(pointFromPixels(500, 50, rect)).toEqual({ x: 100, y: 100 });
    });

    it('keeps a point on the canvas when the pointer leaves it', () => {
      expect(pointFromPixels(-50, 900, rect)).toEqual({ x: 0, y: 0 });
      expect(pointFromPixels(900, -50, rect)).toEqual({ x: 100, y: 100 });
    });

    it('the arrow keys are a full alternative to dragging', () => {
      const from = { x: 50, y: 50 };
      expect(nudgePoint(from, 'ArrowRight', false)).toEqual({ x: 51, y: 50 });
      expect(nudgePoint(from, 'ArrowLeft', false)).toEqual({ x: 49, y: 50 });
      expect(nudgePoint(from, 'ArrowUp', false)).toEqual({ x: 50, y: 51 });
      expect(nudgePoint(from, 'ArrowDown', true)).toEqual({ x: 50, y: 45 });
      expect(nudgePoint({ x: 100, y: 0 }, 'ArrowRight', true)).toEqual({ x: 100, y: 0 });
      expect(nudgePoint(from, 'Tab', false)).toBeNull();
    });

    it('axes are the user\'s choice, but must be named and different', () => {
      const axis = (name: string) => ({ name, low: 'L', high: 'H' });
      expect(hasErrors(validateAxes(axis('Price'), axis('Trust')))).toBe(false);
      expect(validateAxes(axis(''), axis('')).xName).toBeDefined();
      expect(validateAxes(axis('Price'), axis(' price ')).yName).toMatch(/different/);
    });

    it('an unplaced statement still has a stable place', () => {
      expect(pointFor({ points: {} }, 'POS-999')).toEqual(defaultPoint('POS-999'));
      expect(pointFor({ points: { 'POS-999': { x: 1, y: 2 } } }, 'POS-999')).toEqual({ x: 1, y: 2 });
    });
  });

  describe('FR-3.2.04 statement builder', () => {
    const market = getBrandMarketSeed('default');
    const ok = market.positionings.find((p) => p.proofLinks.length > 0) as Positioning;
    const bare = market.positionings.find((p) => p.proofLinks.length === 0) as Positioning;
    const insights = getResearchSeed('default').insights;
    const brands = getPackDB('default').brands;

    it('reads the four fields as one sentence', () => {
      const sentence = positioningSentence({ target: 'New parents', category: 'Home hub', benefit: 'Save an hour a day', proof: 'Rated first by 8 in 10 users.' });
      expect(sentence).toBe('For New parents, Home hub is positioned to save an hour a day, with this proof: rated first by 8 in 10 users.');
    });

    it('marks what is still empty rather than dropping it', () => {
      expect(positioningSentence({ target: '', category: '', benefit: '', proof: '' })).toBe(
        'For [target], [category] is positioned to [benefit], with this proof: [proof].',
      );
    });

    it('acceptance: no linked proof blocks approval and names the missing link', () => {
      expect(approvalBlockers(bare, bare.id, proofFor('default'))).toContain(MISSING_PROOF);
      expect(MISSING_PROOF).toMatch(/M2\.1/);
      expect(MISSING_PROOF).toMatch(/M6\.1/);
    });

    it('typed proof wording is not a link', () => {
      const typed = { ...bare, proof: 'Everyone agrees.' };
      expect(approvalBlockers(typed, typed.id, proofFor('default'))).toEqual([MISSING_PROOF]);
    });

    it('passes with real proof and complete wording', () => {
      expect(approvalBlockers(ok, ok.id, proofFor('default'))).toEqual([]);
    });

    it('a link to nothing is not proof', () => {
      const dangling = { ...ok, proofLinks: [{ kind: 'insight' as const, id: 'INS-999' }] };
      const blockers = approvalBlockers(dangling, dangling.id, proofFor('default'));
      expect(blockers).toContain(MISSING_PROOF);
      expect(blockers).toContain('Insight INS-999 no longer exists.');
    });

    it('a concept test counts only once it has returned a pass, on this statement', () => {
      const waiting = { ...conceptTestFrom({ ...ok }, [], 'X'), id: 'CPT-009' };
      const passed = returned('CPT-010', ok.id, 'Passed');
      const failed = returned('CPT-011', ok.id, 'Failed');
      const other = returned('CPT-012', 'POS-999', 'Passed');
      const ctx = proofFor('default', [waiting, passed, failed, other]);
      const check = (id: string) => proofLinkProblem({ kind: 'concept-test', id }, ok.id, ctx);
      expect(check('CPT-009')).toMatch(/has not returned a result/);
      expect(check('CPT-010')).toBeNull();
      expect(check('CPT-011')).toMatch(/failed/);
      expect(check('CPT-012')).toMatch(/different statement/);
      expect(check('CPT-999')).toMatch(/no longer exists/);
    });

    it('offers insights on the brand family, never an unrelated brand', () => {
      const family = brandFamily('BRD-002', brands);
      expect(family).toEqual(expect.arrayContaining(['BRD-001', 'BRD-002']));
      expect(family).not.toContain('BRD-004');
      const offers = offeredProof({ id: 'P', brandId: 'BRD-002', proofLinks: [] }, insights, [], brands);
      const offered = insights.filter((i) => offers.some((o) => o.link.id === i.id));
      expect(offered.length).toBeGreaterThan(0);
      expect(offered.every((i) => i.brandIds.some((id) => family.includes(id)))).toBe(true);
      expect(insights.some((i) => i.brandIds.includes('BRD-004') && offers.some((o) => o.link.id === i.id))).toBe(false);
    });

    it('offers a brand-free insight to everyone, and nothing already linked', () => {
      const open = { ...insights[0], id: 'INS-X', brandIds: [] };
      const offers = offeredProof({ id: 'P', brandId: 'BRD-003', proofLinks: [] }, [open], [], brands);
      expect(offers.map((o) => o.link.id)).toEqual(['INS-X']);
      const linked = offeredProof({ id: 'P', brandId: 'BRD-003', proofLinks: [{ kind: 'insight', id: 'INS-X' }] }, [open], [], brands);
      expect(linked).toEqual([]);
    });

    it('offers a concept test only once a pass has returned', () => {
      const position = { id: 'P', brandId: 'BRD-003', proofLinks: [] };
      const waiting = { ...conceptTestFrom({ ...ok, id: 'P' }, [], 'X'), id: 'CPT-001' };
      expect(offeredProof(position, [], [waiting], brands)).toEqual([]);
      expect(offeredProof(position, [], [returned('CPT-002', 'P', 'Failed')], brands)).toEqual([]);
      const offers = offeredProof(position, [], [returned('CPT-003', 'P', 'Passed')], brands);
      expect(offers.map((o) => o.link)).toEqual([{ kind: 'concept-test', id: 'CPT-003' }]);
      expect(offers[0].label).toMatch(/simulated/);
    });

    it('sets positioning per product, once per target', () => {
      const draft = { ...emptyPositioningDraft('BRD-002'), targetSegmentId: 'TSG-001', target: 't', category: 'c', benefit: 'b' };
      expect(validatePositioningDraft(draft, [], ['PRD-003']).productId).toMatch(/per product/);
      expect(validatePositioningDraft(draft, [], []).productId).toBeUndefined();
      const taken = { ...draft, productId: 'PRD-003' };
      const others = [{ ...ok, brandId: 'BRD-002', productId: 'PRD-003', targetSegmentId: 'TSG-001' }];
      expect(validatePositioningDraft(taken, others, ['PRD-003']).targetSegmentId).toMatch(/already has a statement/);
    });

    it('an approved statement that changes goes back to draft', () => {
      const approved = market.positionings.find((p) => p.status === 'Approved') as Positioning;
      const draft = draftFromPositioning(approved);
      expect(statusAfterEdit(approved, draft)).toBe('Approved');
      expect(statusAfterEdit(approved, { ...draft, benefit: 'Something else' })).toBe('Draft');
      expect(statusAfterEdit(approved, { ...draft, proofLinks: [] })).toBe('Draft');
    });
  });

  describe('FR-3.2.05 concept test link', () => {
    const market = getBrandMarketSeed('default');
    const [positioning] = market.positionings;

    it('a test needs complete wording but not proof, since it can earn proof', () => {
      const bare = market.positionings.find((p) => p.proofLinks.length === 0) as Positioning;
      expect(sendToTestBlockers(bare, bare.id, [])).toEqual([]);
      expect(sendToTestBlockers({ ...bare, benefit: ' ' }, bare.id, [])).toEqual(['Benefit is empty.']);
    });

    it('allows one test in flight at a time', () => {
      const waiting = { ...conceptTestFrom(positioning, [], 'X'), id: 'CPT-001' };
      expect(sendToTestBlockers(positioning, positioning.id, [waiting])).toEqual(['A concept test is already awaiting its result.']);
    });

    it('labels every test simulated and freezes the wording it tested', () => {
      const test = conceptTestFrom(positioning, ['PER-001'], 'STK-001');
      expect(test).toMatchObject({
        simulated: true,
        status: 'Awaiting result',
        positioningId: positioning.id,
        statement: positioningSentence(positioning),
        personaIds: ['PER-001'],
        sentOn: TODAY,
      });
    });

    it('returns the same result every time, on the right side of the pass line', () => {
      expect(simulatedResult({ id: 'CPT-001' }, 'Passed')).toEqual(simulatedResult({ id: 'CPT-001' }, 'Passed'));
      for (const id of ['CPT-001', 'CPT-002', 'CPT-003', 'CPT-004', 'CPT-005']) {
        expect(simulatedResult({ id }, 'Passed').topBoxPct).toBeGreaterThanOrEqual(CONCEPT_TEST_PASS_PCT);
        expect(simulatedResult({ id }, 'Failed').topBoxPct).toBeLessThan(CONCEPT_TEST_PASS_PCT);
      }
      expect(simulatedResult({ id: 'CPT-001' }, 'Failed')).toMatchObject({ status: 'Result returned', returnedOn: TODAY, outcome: 'Failed' });
    });

    it('a result updates the status, and never approves on its own', () => {
      expect(statusAfterResult('Draft', 'Passed')).toBe('In review');
      expect(statusAfterResult('In review', 'Passed')).toBe('In review');
      expect(statusAfterResult('Approved', 'Passed')).toBe('Approved');
      expect(statusAfterResult('Draft', 'Failed')).toBe('Draft');
      expect(statusAfterResult('In review', 'Failed')).toBe('Draft');
      expect(statusAfterResult('Approved', 'Failed')).toBe('Draft');
    });

    it('reads the newest test as the state of the statement', () => {
      const old = returned('CPT-001', 'P', 'Failed');
      const newer = { ...conceptTestFrom({ ...positioning, id: 'P' }, [], 'X'), id: 'CPT-002' };
      expect(testStateOf('P', [])).toBe('Not tested');
      expect(testStateOf('P', [old])).toBe('Failed');
      expect(testStateOf('P', [old, newer])).toBe('Awaiting result');
      expect(testsOf('P', [old, newer]).map((t) => t.id)).toEqual(['CPT-002', 'CPT-001']);
    });
  });

  describe('roles and scope', () => {
    it('maps the spec roles to named app roles', () => {
      expect(STRATEGY_LEAD_ROLES).toEqual(['CMO', 'Campaign Manager']);
      expect(BRAND_STRATEGIST_ROLE).toBe('Brand Manager');
      expect(INSIGHTS_ANALYST_ROLE).toBe('Brand Manager');
      expect(TARGET_APPROVER_ROLE).toBe('CMO');
    });

    it('splits the rights as the spec does', () => {
      expect(canRunScoring('Brand Manager')).toBe(true);
      expect(canRunScoring('Content Manager')).toBe(false);
      expect(canAddSegment('Campaign Manager')).toBe(true);
      expect(canAddSegment('Brand Manager')).toBe(false);
      expect(canApproveTargets('CMO')).toBe(true);
      expect(canApproveTargets('Campaign Manager')).toBe(false);
      expect(canEditMapAxes('Campaign Manager')).toBe(true);
      expect(canEditMapAxes('Brand Manager')).toBe(false);
      expect(canEditSegment('Brand Manager', { brandIds: [] }, ['BRD-001'])).toBe(false);
      expect(canEditSegment('Executive', { brandIds: [] }, [])).toBe(false);
    });

    it('holds a brand role to its own brands', () => {
      expect(canEditSegment('Campaign Manager', { brandIds: ['BRD-002'] }, ['BRD-002'])).toBe(true);
      expect(canEditSegment('Campaign Manager', { brandIds: ['BRD-004'] }, ['BRD-002'])).toBe(false);
      expect(canEditSegment('Campaign Manager', { brandIds: [] }, ['BRD-002'])).toBe(true);
      expect(canEditPositioning('Brand Manager', 'BRD-003', ['BRD-003'])).toBe(true);
      expect(canEditPositioning('Brand Manager', 'BRD-002', ['BRD-003'])).toBe(false);
      expect(canEditPositioning('CMO', 'BRD-002', [])).toBe(true);
      expect(canApprovePositioning('Brand Manager', 'BRD-003', ['BRD-003'])).toBe(false);
      expect(canApprovePositioning('Campaign Manager', 'BRD-002', ['BRD-002'])).toBe(true);
    });

    it('a shared segment stays in every scope; a brand segment stays with its brand', () => {
      expect(segmentInScope({ brandIds: [] }, ['BRD-001'])).toBe(true);
      expect(segmentInScope({ brandIds: ['BRD-002'] }, ['BRD-001'])).toBe(false);
      expect(segmentInScope({ brandIds: ['BRD-002', 'BRD-001'] }, ['BRD-001'])).toBe(true);
      expect(positioningInScope({ brandId: 'BRD-002' }, ['BRD-001'])).toBe(false);
    });
  });

  it('every KPI tile carries a unit, a period, a refresh and a source label', () => {
    const market = getBrandMarketSeed('default');
    const tiles = stpTiles({
      allSegments: market.targetSegments,
      sizes: market.targetSegments.map((s) => computeSegmentSize(s, sizingFor('default'))),
      positionings: market.positionings,
      tests: getStpSeed('default').conceptTests,
      proof: proofFor('default'),
    });
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.unitLabel, tile.name).toBeTruthy();
      expect(tile.periodLabel, tile.name).toBeTruthy();
      expect(tile.lastRefreshAt, tile.name).toBeTruthy();
      expect(tile.sourceLabel, tile.name).toBeTruthy();
    }
    expect(tiles.find((t) => t.name === 'Concept tests awaiting')?.sourceLabel).toBe('Simulated');
    expect(tiles.find((t) => t.name === 'Statements approved')?.status).toBe('At risk');
  });
});

describe('M3.2 through the mounted page', () => {
  const market = getBrandMarketSeed('default');
  const seed = getStpSeed('default');
  const customer = getCustomerDataSeed('default');
  const bare = market.positionings.find((p) => p.proofLinks.length === 0) as Positioning;
  const approved = market.positionings.find((p) => p.status === 'Approved') as Positioning;
  const [awaiting] = seed.conceptTests;
  const editable = market.targetSegments[0];

  const view = {} as {
    segments: TargetSegment[];
    positionings: Positioning[];
    details: SegmentDetail[];
    scoring: ScoringModel[];
    approvals: TargetApproval[];
    maps: PositioningMap[];
    tests: ConceptTest[];
    individuals: { update: (id: string, patch: Partial<Individual>) => void };
    audit: string[];
  };

  function Probe() {
    view.segments = useCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, market.targetSegments).records;
    view.positionings = useCollection<Positioning>(BRAND_COLLECTIONS.positionings, market.positionings).records;
    view.details = useCollection<SegmentDetail>(STP_COLLECTIONS.segmentDetails, seed.segmentDetails).records;
    view.scoring = useCollection<ScoringModel>(STP_COLLECTIONS.scoring, seed.scoring).records;
    view.approvals = useCollection<TargetApproval>(STP_COLLECTIONS.targetApprovals, seed.targetApprovals).records;
    view.maps = useCollection<PositioningMap>(STP_COLLECTIONS.maps, seed.maps).records;
    view.tests = useCollection<ConceptTest>(STP_COLLECTIONS.conceptTests, seed.conceptTests).records;
    const people = useCollection<Individual>('customers.individuals', customer.individuals);
    view.individuals = { update: people.updateIn };
    view.audit = useAuditRecords().map((r) => r.action);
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
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(StpPage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option', { name: option })[0]);
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const rows = (list: string) => screen.getAllByTestId(`${list}-row`);
  const row = (list: string, id: string) => rows(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const positioning = (id: string) => view.positionings.find((p) => p.id === id) as Positioning;
  const targetCount = () => view.segments.filter((s) => s.isTarget).length;
  const check = (segment: TargetSegment) => fireEvent.click(screen.getByRole('checkbox', { name: `${segment.name} is a target` }));
  const segmentNamed = (id: string) => market.targetSegments.find((s) => s.id === id) as TargetSegment;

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

  it('shows the active scope in the header, and the role mapping', () => {
    mount('/stp', 'CMO', { brandId: 'BRD-002' });
    expect(screen.getByText(/Scope: Solara/)).toBeInTheDocument();
    expect(screen.getByText(/Strategy lead is the CMO or Campaign Manager/)).toBeInTheDocument();
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
  });

  it('filters by brand, keeps shared segments, and the CSV respects it', () => {
    mount('/stp', 'CMO', { brandId: 'BRD-002' });
    const ids = rows('stp-segments').map((r) => r.getAttribute('data-row-id'));
    const expected = market.targetSegments.filter((s) => s.brandIds.length === 0 || s.brandIds.includes('BRD-002'));
    expect([...ids].sort()).toEqual(expected.map((s) => s.id).sort());
    click(/Export CSV/);
    const [, exported] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
    expect(exported.map((r) => r.Segment).sort()).toEqual(expected.map((s) => s.name).sort());
    expect(exported.map((r) => r.Rank).sort()).toEqual(expected.map((_, index) => index + 1));
  });

  describe('FR-3.2.01 scoring', () => {
    const shown = (testId: string) =>
      Object.fromEntries(rows('stp-scoring').map((r) => [r.getAttribute('data-row-id'), Number(within(r).getByTestId(testId).textContent)]));
    const allOnFit = () => {
      for (const label of ['Size', 'Growth', 'Margin', 'Competition']) type(`${label} weight`, '0');
      type('Fit weight', '100');
    };

    it('acceptance: the preview ranks match the saved ranks after save', () => {
      mount('/stp?tab=scoring');
      const before = shown('saved-rank');
      allOnFit();

      const preview = shown('preview-rank');
      expect(preview).not.toEqual(before);
      expect(shown('saved-rank'), 'a preview must not move the saved ranks').toEqual(before);
      expect(view.scoring[0].weights).toEqual(DEFAULT_WEIGHTS);
      expect(screen.getByTestId('preview-state')).toHaveTextContent(/Preview only/);

      click('Save weights');

      expect(view.scoring[0].weights).toEqual({ size: 0, growth: 0, margin: 0, competition: 0, fit: 100 });
      expect(shown('saved-rank')).toEqual(preview);
      expect(shown('preview-rank')).toEqual(preview);
      expect(view.audit).toContain('stp.scoring.updated');

      fireEvent.mouseDown(screen.getByRole('tab', { name: 'STP worksheet' }), { button: 0 });
      const worksheet = Object.fromEntries(
        rows('stp-output').map((r) => [r.getAttribute('data-row-id'), Number(r.querySelector('td')?.textContent)]),
      );
      expect(worksheet, 'every tab reads the same ranks').toEqual(preview);
    });

    it('holds inside a brand scope, ranking the same list in both columns', () => {
      mount('/stp?tab=scoring', 'CMO', { brandId: 'BRD-002' });
      allOnFit();
      const preview = shown('preview-rank');
      expect(Object.values(preview).sort()).toEqual(Object.keys(preview).map((_, index) => index + 1));
      click('Save weights');
      expect(shown('saved-rank')).toEqual(preview);
    });

    it('a discarded preview leaves the model alone', () => {
      mount('/stp?tab=scoring');
      const before = shown('saved-rank');
      allOnFit();
      click('Reset to saved');
      expect(shown('preview-rank')).toEqual(before);
      expect(view.scoring[0].weights).toEqual(DEFAULT_WEIGHTS);
    });

    it('will not save a model with no weight', () => {
      mount('/stp?tab=scoring');
      allOnFit();
      type('Fit weight', '0');
      expect(screen.getByRole('alert')).toHaveTextContent(/at least one criterion/);
      click('Save weights');
      expect(view.scoring[0].weights).toEqual(DEFAULT_WEIGHTS);
    });

    it('a role outside scoring can read it but not change it', () => {
      mount('/stp?tab=scoring', 'Executive');
      expect(screen.getByLabelText('Fit weight')).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save weights' })).toBeNull();
    });

    it('the insights analyst, a Brand Manager, can run it', () => {
      mount('/stp?tab=scoring', 'Brand Manager');
      expect(screen.getByLabelText('Fit weight')).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Save weights' })).toBeInTheDocument();
    });
  });

  describe('FR-3.2.02 segment definition', () => {
    const open = () => click(`Edit ${editable.name}`);
    const rule = (value: string) => type('Rule', value);

    it('labels each size with where it came from', () => {
      mount('/stp');
      expect(within(row('stp-segments', editable.id)).getByText('Seed estimate')).toBeInTheDocument();
      expect(within(row('stp-segments', editable.id)).getByText(editable.rule)).toBeInTheDocument();
    });

    it('changing a rule shows the new size before anything is saved', () => {
      mount('/stp');
      open();
      const before = computeSegmentSize(editable, sizingFor('default'));
      expect(screen.getByTestId('size-preview')).toHaveTextContent('Seed estimate');

      rule("region = 'EMEA'");

      const expected = customer.individuals.filter((p) => p.regionId === 'REG-EMEA').length;
      const related = new Set(customer.relationships.filter((r) => editable.brandIds.includes(r.brandId)).map((r) => r.individualId));
      const count = customer.individuals.filter((p) => p.regionId === 'REG-EMEA' && related.has(p.id)).length;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(expected);
      const preview = screen.getByTestId('size-preview');
      expect(preview).toHaveTextContent(`New size ${count}`);
      expect(preview).toHaveTextContent('Computed');
      expect(preview).toHaveTextContent(`Saved size`);
      expect(before.source).toBe('Seed estimate');
      expect(view.segments[0].rule).toBe(editable.rule);

      click('Save segment');
      expect(view.segments.find((s) => s.id === editable.id)?.rule).toBe("region = 'EMEA'");
      const cell = within(row('stp-segments', editable.id)).getByText('Computed').parentElement as HTMLElement;
      expect(cell).toHaveTextContent(`${count}Computed`);
    });

    it('counts live people, so the list follows a change to a profile', () => {
      mount('/stp');
      open();
      rule("region = 'EMEA'");
      click('Save segment');
      const cell = within(row('stp-segments', editable.id)).getByText('Computed').parentElement as HTMLElement;
      const before = Number(cell.textContent?.replace(/\D/g, ''));
      const related = new Set(customer.relationships.filter((r) => editable.brandIds.includes(r.brandId)).map((r) => r.individualId));
      const person = customer.individuals.find((p) => p.regionId === 'REG-EMEA' && related.has(p.id)) as Individual;
      act(() => view.individuals.update(person.id, { anonymised: true }));
      const after = within(row('stp-segments', editable.id)).getByText('Computed').parentElement as HTMLElement;
      expect(Number(after.textContent?.replace(/\D/g, ''))).toBe(before - 1);
    });

    it('acceptance: a rule that returns zero profiles cannot be saved without a warning', () => {
      mount('/stp');
      open();
      rule("region = 'Nowhere'");
      expect(screen.getByTestId('size-preview')).toHaveTextContent(/returns zero profiles/);

      click('Save segment');
      expect(screen.getByRole('alert')).toHaveTextContent(/zero profiles.*Not saved yet/);
      expect(view.segments.find((s) => s.id === editable.id)?.rule).toBe(editable.rule);
      expect(screen.getByLabelText('Rule')).toHaveValue("region = 'Nowhere'");

      click('Save anyway');
      expect(view.segments.find((s) => s.id === editable.id)?.rule).toBe("region = 'Nowhere'");
      expect(view.details.find((d) => d.id === editable.id)?.sizeWarningAcknowledged).toBe(true);
      expect(within(row('stp-segments', editable.id)).getByText(/returns zero profiles/)).toBeInTheDocument();
    });

    it('a warning covers one rule, so changing the rule withdraws "Save anyway"', () => {
      mount('/stp');
      open();
      rule("region = 'Nowhere'");
      click('Save segment');
      expect(screen.getByRole('button', { name: 'Save anyway' })).toBeInTheDocument();

      rule("region = 'Elsewhere'");
      expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();
      click('Save segment');
      expect(view.segments.find((s) => s.id === editable.id)?.rule).toBe(editable.rule);
      expect(screen.getByRole('alert')).toHaveTextContent(/zero profiles/);
    });

    it('warns too when a new rule cannot be sized at all', () => {
      mount('/stp');
      click('New segment');
      type('Name', 'Cat people');
      type('Description', 'People who like cats.');
      pick('Segment type', 'Lifestyle');
      rule("likes('cats')");
      expect(screen.getByTestId('size-preview')).toHaveTextContent('Unknown');
      const before = view.segments.length;
      click('Save segment');
      expect(view.segments).toHaveLength(before);
      click('Save anyway');
      expect(view.segments).toHaveLength(before + 1);
    });

    it('creates a shared or a brand-specific segment, with its type limited by the model', () => {
      mount('/stp');
      click('New segment');
      type('Name', 'Regional banks');
      type('Description', 'Banks over a thousand staff.');
      fireEvent.click(screen.getByLabelText('Shared across every brand'));
      click('Save segment');
      expect(screen.getByRole('alert')).toHaveTextContent(/Choose a brand/);

      fireEvent.click(screen.getByLabelText('GridWorks'));
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Segment type' }), { key: 'ArrowDown' });
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Firmographic']);
      fireEvent.click(screen.getByRole('option', { name: 'Firmographic' }));
      click('Use an example rule');
      expect(screen.getByLabelText('Rule')).toHaveValue(exampleRule('Firmographic', sizingFor('default')));
      type('Rule', 'employees >= 1');
      fireEvent.click(screen.getByLabelText(/Upgrade-ready Uma/));
      click('Save segment');

      const created = view.segments.find((s) => s.name === 'Regional banks') as TargetSegment;
      expect(created).toMatchObject({ id: 'TSG-009', brandIds: ['BRD-004'], applies: 'B2B', isTarget: false, segmentId: '', personaIds: ['PER-001'] });
      expect(view.details.find((d) => d.id === created.id)).toMatchObject({ basis: 'Firmographic', description: 'Banks over a thousand staff.' });
      expect(view.audit).toEqual(expect.arrayContaining(['stp.segments.created', 'stp.segmentDetails.created']));
    });

    it('a failed save shows the error by the field and keeps what was typed', () => {
      mount('/stp');
      open();
      type('Description', 'Rewritten.');
      type('Name', '');
      click('Save segment');
      expect(within(screen.getByRole('dialog')).getAllByText('Name the segment.')).toHaveLength(2);
      expect(screen.getByLabelText('Description')).toHaveValue('Rewritten.');
    });

    it('a target keeps at least one persona', () => {
      mount('/stp');
      open();
      for (const id of editable.personaIds) {
        const persona = getPackDB('default').customerPersonas.find((p) => p.id === id);
        fireEvent.click(screen.getByLabelText(new RegExp(persona?.name as string)));
      }
      click('Save segment');
      expect(within(screen.getByRole('dialog')).getAllByText('A target links to at least one persona.').length).toBeGreaterThan(0);
      expect(view.segments.find((s) => s.id === editable.id)?.personaIds).toEqual(editable.personaIds);
    });

    it('offers no edit to a role that cannot define segments', () => {
      mount('/stp', 'Brand Manager');
      expect(screen.queryByRole('button', { name: `Edit ${editable.name}` })).toBeNull();
      expect(screen.queryByRole('button', { name: 'New segment' })).toBeNull();
    });
  });

  describe('FR-3.2.03 STP worksheet', () => {
    const selectFive = () => {
      check(segmentNamed('TSG-004'));
      check(segmentNamed('TSG-006'));
      expect(targetCount()).toBe(5);
    };

    it('has the three parts', () => {
      mount('/stp?tab=worksheet');
      expect(screen.getByRole('heading', { name: /Part 1: segmentation output/ })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Part 2: target selection/ })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Part 3: positioning map/ })).toBeInTheDocument();
      expect(screen.getByTestId('target-approval')).toHaveTextContent('Approved');
    });

    it('acceptance: selecting more than five targets is blocked with a message', () => {
      mount('/stp?tab=worksheet');
      selectFive();
      const sixth = segmentNamed('TSG-008');
      check(sixth);

      expect(screen.getByTestId('target-block')).toHaveTextContent(`No more than 5 targets can be selected. Clear one before adding ${sixth.name}.`);
      expect(targetCount()).toBe(5);
      expect(screen.getByRole('checkbox', { name: `${sixth.name} is a target` })).not.toBeChecked();
      expect(view.segments.find((s) => s.id === sixth.id)?.isTarget).toBe(false);
    });

    it('still blocks when the other targets are outside the scope on screen', () => {
      mount('/stp?tab=worksheet', 'CMO', { brandId: 'BRD-001' });
      check(segmentNamed('TSG-004'));
      check(segmentNamed('TSG-006'));
      const shown = screen.getAllByRole('checkbox', { name: /is a target/ }).filter((box) => box.getAttribute('data-state') === 'checked');
      expect(shown).toHaveLength(3);
      expect(targetCount()).toBe(5);

      check(segmentNamed('TSG-008'));
      expect(screen.getByTestId('target-block')).toHaveTextContent(/2 of them are outside this scope/);
      expect(targetCount()).toBe(5);
    });

    it('clearing one lifts the block', () => {
      mount('/stp?tab=worksheet');
      selectFive();
      check(segmentNamed('TSG-008'));
      check(segmentNamed('TSG-004'));
      expect(screen.queryByTestId('target-block')).toBeNull();
      check(segmentNamed('TSG-008'));
      expect(view.segments.find((s) => s.id === 'TSG-008')?.isTarget).toBe(true);
    });

    it('the CMO approves targets, and a change asks for approval again', () => {
      mount('/stp?tab=worksheet');
      check(segmentNamed('TSG-004'));
      expect(screen.getByTestId('target-approval')).toHaveTextContent('Changed since approval');
      click('Approve targets');
      expect(screen.getByTestId('target-approval')).toHaveTextContent('Approved');
      const latest = latestTargetApproval(view.approvals) as TargetApproval;
      expect(latest.id).toBe('TAP-002');
      expect([...latest.segmentIds].sort()).toEqual(['TSG-001', 'TSG-002', 'TSG-003', 'TSG-004']);
      expect(screen.queryByRole('button', { name: 'Approve targets' })).toBeNull();
    });

    it('fewer than three cannot be approved', () => {
      mount('/stp?tab=worksheet');
      check(segmentNamed('TSG-003'));
      expect(screen.getByTestId('target-count')).toHaveTextContent(/at least 1 more/);
      click('Approve targets');
      expect(screen.getByRole('alert')).toHaveTextContent(/Select 3 to 5 targets/);
      expect(view.approvals).toHaveLength(1);
    });

    it('a strategy lead other than the CMO can select but not approve', () => {
      holdEveryBrand('Campaign Manager');
      mount('/stp?tab=worksheet', 'Campaign Manager');
      check(segmentNamed('TSG-006'));
      expect(targetCount()).toBe(4);
      expect(screen.queryByRole('button', { name: 'Approve targets' })).toBeNull();
      expect(screen.getByText(/Waiting for the CMO to approve/)).toBeInTheDocument();
    });

    it('a read-only role cannot change targets', () => {
      mount('/stp?tab=worksheet', 'Executive');
      expect(screen.getByRole('checkbox', { name: `${editable.name} is a target` })).toBeDisabled();
    });

    describe('positioning map', () => {
      const pointer = (el: Element, name: string, clientX: number, clientY: number) =>
        fireEvent(el, new MouseEvent(name, { bubbles: true, clientX, clientY }));
      const point = (id: string) =>
        screen.getAllByTestId('map-point').find((p) => p.getAttribute('data-point-id') === id) as HTMLElement;
      const coords = (id: string) => ({ x: Number(point(id).getAttribute('data-x')), y: Number(point(id).getAttribute('data-y')) });
      const sizeCanvas = () => {
        screen.getByTestId('map-canvas').getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect;
      };

      it('places a point by dragging on the canvas, and writes once on save', () => {
        mount('/stp?tab=worksheet');
        sizeCanvas();
        const id = market.positionings[0].id;
        pointer(point(id), 'pointerdown', 10, 10);
        pointer(point(id), 'pointermove', 100, 100);
        pointer(point(id), 'pointermove', 300, 50);
        pointer(point(id), 'pointerup', 300, 50);
        pointer(point(id), 'pointermove', 10, 10);

        expect(coords(id)).toEqual({ x: 75, y: 75 });
        expect(view.maps[0].points[id]).toEqual(seed.maps[0].points[id]);
        expect(screen.getByTestId('map-dirty')).toBeInTheDocument();

        click('Save map');
        expect(view.maps[0].points[id]).toEqual({ x: 75, y: 75 });
        expect(view.audit.filter((a) => a === 'stp.maps.updated')).toHaveLength(1);
      });

      it('the arrow keys place a point without a mouse', () => {
        mount('/stp?tab=worksheet');
        const id = market.positionings[1].id;
        const start = seed.maps[0].points[id];
        fireEvent.keyDown(point(id), { key: 'ArrowRight' });
        fireEvent.keyDown(point(id), { key: 'ArrowUp', shiftKey: true });
        expect(coords(id)).toEqual({ x: start.x + 1, y: start.y + 5 });
        expect(point(id)).toHaveAccessibleName(new RegExp(`Price position ${start.x + 1}, Proposition ${start.y + 5}`));
        click('Save map');
        expect(view.maps[0].points[id]).toEqual({ x: start.x + 1, y: start.y + 5 });
      });

      it('takes the axes the user chooses, and they label the map', () => {
        mount('/stp?tab=worksheet');
        type('Horizontal axis', 'Trust');
        type('Vertical axis', 'Trust');
        click('Save map');
        expect(screen.getByText('The two axes must measure different things.')).toBeInTheDocument();
        expect(view.maps[0].xAxis.name).toBe('Price position');
        type('Vertical axis', 'Innovation');
        type('Vertical low end', 'Follower');
        click('Save map');
        expect(view.maps[0]).toMatchObject({ xAxis: { name: 'Trust' }, yAxis: { name: 'Innovation', low: 'Follower' } });
        expect(screen.getByRole('group', { name: /Trust across, Innovation up/ })).toBeInTheDocument();
      });

      it('a save inside a brand scope keeps the points it cannot see', () => {
        mount('/stp?tab=worksheet', 'CMO', { brandId: approved.brandId });
        const hidden = market.positionings.find((p) => p.brandId !== approved.brandId) as Positioning;
        expect(screen.getAllByTestId('map-point').map((p) => p.getAttribute('data-point-id'))).not.toContain(hidden.id);
        fireEvent.keyDown(point(approved.id), { key: 'ArrowLeft' });
        click('Save map');
        expect(view.maps[0].points[hidden.id]).toEqual(seed.maps[0].points[hidden.id]);
      });

      it("a brand strategist moves their own brand's point, but the shared axes stay with the strategy lead", () => {
        mount('/stp?tab=worksheet', 'Brand Manager');
        const own = market.positionings.find((p) => p.brandId === 'BRD-003') as Positioning;
        const other = market.positionings.find((p) => p.brandId !== 'BRD-003') as Positioning;
        expect(screen.getByLabelText('Horizontal axis')).toBeDisabled();
        const start = coords(own.id);
        fireEvent.keyDown(point(own.id), { key: 'ArrowRight' });
        expect(coords(own.id).x).toBe(start.x + 1);
        /* SC-04: another brand's point is not on this person's map at all. */
        expect(point(other.id)).toBeUndefined();
      });

      it('a read-only role cannot move a point', () => {
        mount('/stp?tab=worksheet', 'Executive');
        sizeCanvas();
        const id = market.positionings[0].id;
        const start = coords(id);
        pointer(point(id), 'pointerdown', 10, 10);
        pointer(point(id), 'pointermove', 100, 100);
        fireEvent.keyDown(point(id), { key: 'ArrowRight' });
        expect(coords(id)).toEqual(start);
        expect(screen.queryByRole('button', { name: 'Save map' })).toBeNull();
      });
    });
  });

  describe('FR-3.2.04 positioning statement builder', () => {
    const openBare = (role: AppRole = 'CMO') => mount(`/stp?tab=positioning&positioning=${bare.id}`, role);

    it('shows the seeded statement with no proof as unable to be approved', () => {
      openBare();
      expect(within(row('stp-positionings', bare.id)).getByText('None')).toBeInTheDocument();
      expect(screen.getByTestId('proof-links')).toHaveTextContent(/No linked proof/);
    });

    it('acceptance: an approval attempt with no linked proof is blocked and lists the missing link', () => {
      openBare();
      click('Approve statement');
      const block = screen.getByTestId('positioning-block');
      expect(block).toHaveTextContent('Approval blocked');
      expect(block).toHaveTextContent(MISSING_PROOF);
      expect(positioning(bare.id).status).toBe('Draft');
      expect(screen.getByTestId('record-status')).toHaveTextContent('Draft');
    });

    it('typed proof wording alone is still blocked', () => {
      openBare();
      type('Proof', 'Everyone says so.');
      click('Approve statement');
      expect(screen.getByTestId('positioning-block')).toHaveTextContent(MISSING_PROOF);
      expect(positioning(bare.id).status).toBe('Draft');
    });

    it('links an M2.1 insight, and then approval goes through', () => {
      openBare();
      pick('Add proof', /^INS-/);
      expect((screen.getByLabelText('Proof') as HTMLTextAreaElement).value.length).toBeGreaterThan(0);
      click('Approve statement');
      expect(positioning(bare.id).status).toBe('Approved');
      expect(positioning(bare.id).proofLinks).toHaveLength(1);
      expect(screen.getByTestId('record-status')).toHaveTextContent('Approved');
      expect(screen.queryByTestId('positioning-block')).toBeNull();
    });

    it('offers no insight from an unrelated brand', () => {
      openBare();
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Add proof' }), { key: 'ArrowDown' });
      const offered = screen.getAllByRole('option').map((o) => o.textContent?.split(':')[0]);
      const insights = getResearchSeed('default').insights;
      expect(offered.length).toBeGreaterThan(0);
      for (const id of offered) {
        expect(insights.find((i) => i.id === id)?.brandIds).not.toContain('BRD-004');
      }
    });

    it('the preview follows every keystroke', () => {
      openBare();
      type('Target', 'Weekend cyclists');
      type('Benefit', 'Ride further');
      const preview = screen.getByTestId('statement-preview');
      expect(preview).toHaveTextContent(`For Weekend cyclists, ${bare.category} is positioned to ride further, with this proof: [proof].`);
      type('Proof', 'Tested on 200 riders');
      expect(preview).toHaveTextContent('with this proof: tested on 200 riders.');
      expect(positioning(bare.id).target).toBe(bare.target);
    });

    it('a failed save shows the error by the field and keeps what was typed', () => {
      openBare();
      type('Category', '');
      type('Proof', 'Kept wording');
      click('Save changes');
      expect(screen.getAllByText('Name the category.')).toHaveLength(2);
      expect(screen.getByLabelText('Proof')).toHaveValue('Kept wording');
      expect(positioning(bare.id).category).toBe(bare.category);
    });

    it('saving a change to an approved statement reopens it', () => {
      mount(`/stp?tab=positioning&positioning=${approved.id}`);
      type('Benefit', 'Something new');
      expect(screen.getByText(/returns the statement to draft/)).toBeInTheDocument();
      click('Save changes');
      expect(positioning(approved.id)).toMatchObject({ status: 'Draft', benefit: 'Something new' });
    });

    it('creates a statement per product', () => {
      mount('/stp?tab=positioning');
      click('New positioning');
      pick('Brand', 'Volt');
      pick('Target segment', new RegExp(segmentNamed('TSG-002').name));
      type('Category', 'Flagship phones');
      type('Benefit', 'Upgrade with confidence');
      click('Create statement');
      expect(screen.getByRole('alert')).toHaveTextContent(/set per product/);
      pick('Product', 'Volt Buds Pro');
      click('Create statement');
      const created = view.positionings.find((p) => p.category === 'Flagship phones') as Positioning;
      expect(created).toMatchObject({ id: 'POS-004', brandId: 'BRD-003', productId: 'PRD-002', status: 'Draft', target: segmentNamed('TSG-002').name });
      expect(screen.getByTestId('record-status')).toHaveTextContent('Draft');
    });

    it('a brand strategist edits their own brand but does not approve', () => {
      const own = market.positionings.find((p) => p.brandId === 'BRD-003') as Positioning;
      mount(`/stp?tab=positioning&positioning=${own.id}`, 'Brand Manager');
      expect(screen.getByRole('button', { name: 'Submit for review' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Approve statement' })).toBeNull();
      click('Submit for review');
      expect(positioning(own.id).status).toBe('In review');
    });

    it('a brand strategist cannot touch another brand', () => {
      openBare('Brand Manager');
      /* SC-04: the record is out of reach, so there is nothing to disable. */
      expect(screen.queryByLabelText('Benefit')).toBeNull();
      expect(screen.queryByRole('button', { name: /Send to concept test/ })).toBeNull();
    });
  });

  describe('FR-3.2.05 concept test link', () => {
    const open = (id: string, role: AppRole = 'CMO') => mount(`/stp?tab=positioning&positioning=${id}`, role);

    it('sends a statement to a concept test in one action, labelled simulated', () => {
      open(bare.id);
      click(/Send to concept test/);
      const created = view.tests.find((t) => t.positioningId === bare.id) as ConceptTest;
      expect(created).toMatchObject({ id: 'CPT-002', simulated: true, status: 'Awaiting result', statement: positioningSentence(bare) });
      const panel = screen.getByTestId('concept-panel');
      expect(within(panel).getByText('Simulated')).toBeInTheDocument();
      expect(within(panel).getAllByText('Awaiting result').length).toBeGreaterThan(0);
      expect(within(row('stp-concept-tests', 'CPT-002')).getByText('Simulated')).toBeInTheDocument();
    });

    it('sends what is on screen, saved first', () => {
      open(bare.id);
      type('Benefit', 'Sleep better');
      click(/Send to concept test/);
      expect(positioning(bare.id).benefit).toBe('Sleep better');
      expect(view.tests.find((t) => t.positioningId === bare.id)?.statement).toContain('sleep better');
    });

    it('will not send a second test while one is waiting', () => {
      open(awaiting.positioningId);
      const before = view.tests.length;
      click(/Send to concept test/);
      expect(view.tests).toHaveLength(before);
      expect(screen.getByTestId('positioning-block')).toHaveTextContent(/already awaiting its result/);
    });

    it('acceptance: a returned result appears on the record without a page refresh', () => {
      open(awaiting.positioningId);
      const record = screen.getByTestId('positioning-record');
      const panel = screen.getByTestId('concept-panel');
      expect(screen.getByTestId('record-status')).toHaveTextContent('Draft');
      expect(screen.queryByTestId('concept-result')).toBeNull();

      click('Simulate a passed result');

      /* The same nodes, updated in place: nothing was remounted or reloaded. */
      expect(record).toBeInTheDocument();
      expect(screen.getByTestId('concept-panel')).toBe(panel);
      expect(screen.getByTestId('concept-result')).toHaveTextContent(/Passed at \d+\.\d% top-two-box from \d+ simulated respondents/);
      expect(screen.getByTestId('record-status')).toHaveTextContent('In review');
      expect(positioning(awaiting.positioningId).status).toBe('In review');
      expect(within(row('stp-positionings', awaiting.positioningId)).getByText('In review')).toBeInTheDocument();
      expect(within(row('stp-positionings', awaiting.positioningId)).getByText('Passed')).toBeInTheDocument();
      expect(view.tests.find((t) => t.id === awaiting.id)).toMatchObject({ status: 'Result returned', outcome: 'Passed', simulated: true });
      expect(screen.queryByRole('button', { name: 'Simulate a passed result' })).toBeNull();
    });

    it('a result lands without disturbing what is being typed', () => {
      open(awaiting.positioningId);
      type('Benefit', 'Half-written thought');
      click('Simulate a passed result');
      expect(screen.getByLabelText('Benefit')).toHaveValue('Half-written thought');
      expect(positioning(awaiting.positioningId).benefit).toBe(market.positionings.find((p) => p.id === awaiting.positioningId)?.benefit);
    });

    it('a passed test then becomes proof, and approves a statement that had none', () => {
      open(bare.id);
      click(/Send to concept test/);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Add proof' }), { key: 'ArrowDown' });
      expect(screen.queryByRole('option', { name: /concept test passed/ })).toBeNull();
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });

      click('Simulate a passed result');
      pick('Add proof', /concept test passed at/);
      click('Approve statement');
      expect(positioning(bare.id).status).toBe('Approved');
      expect(positioning(bare.id).proofLinks).toEqual([{ kind: 'concept-test', id: 'CPT-002' }]);
    });

    it('a failed result is shown, never offered as proof, and leaves approval blocked', () => {
      open(bare.id);
      click(/Send to concept test/);
      click('Simulate a failed result');
      expect(screen.getByTestId('concept-result')).toHaveTextContent(/^Failed at/);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Add proof' }), { key: 'ArrowDown' });
      expect(screen.queryByRole('option', { name: /concept test/ })).toBeNull();
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
      click('Approve statement');
      expect(screen.getByTestId('positioning-block')).toHaveTextContent(MISSING_PROOF);
    });

    it('a failed result takes back an approval', () => {
      open(approved.id);
      click(/Send to concept test/);
      expect(positioning(approved.id).status).toBe('Approved');
      click('Simulate a failed result');
      expect(screen.getByTestId('record-status')).toHaveTextContent('Draft');
      expect(positioning(approved.id).status).toBe('Draft');
    });

    it('a read-only role sees the result but no controls', () => {
      open(awaiting.positioningId, 'Executive');
      expect(within(screen.getByTestId('concept-panel')).getByText('Simulated')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Simulate a passed result' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Send to concept test/ })).toBeNull();
    });

    it('filters tests by the scope of their statement', () => {
      mount('/stp?tab=positioning', 'CMO', { brandId: bare.brandId });
      expect(screen.queryAllByTestId('stp-concept-tests-row')).toHaveLength(0);
      expect(screen.getByText('No concept tests in this scope')).toBeInTheDocument();
    });
  });
});
