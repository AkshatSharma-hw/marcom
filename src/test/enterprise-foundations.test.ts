/**
 * The enterprise layer's acceptance checks: the SC rules that are properties of
 * the data, proved on every pack, plus M1.1's cascade and guards.
 */

import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import {
  assertEnterpriseLinks,
  businessModelOf,
  channelAppliesTo,
  getEnterpriseDB,
  kpiUnitLabel,
  kpisApplicableTo,
  needsProductLink,
  showsAccounts,
  showsHouseholds,
} from '@/data/enterprise';
import {
  DEFAULT_GAP_THRESHOLD_PCT,
  isGapBreached,
  livePlanYear,
  parseTargetCsv,
  requestsBlockingFocusRemoval,
  UNLINKED_FOCUS_ID,
  resolveCascade,
  spendByFocusArea,
  splitExact,
  validateGoalDraft,
} from '@/data/enterprise/strategy';
import { transitionBlockReason } from '@/pages/CampaignDetail';
import type { CascadeNode } from '@/data/enterprise';
import { packClock } from '@/lib/demoClock';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

function childSumsHold(nodes: CascadeNode[]): void {
  for (const parent of nodes) {
    const kids = nodes.filter((n) => n.parentId === parent.id);
    if (kids.length === 0) continue;
    const total = kids.reduce((a, k) => a + k.target, 0);
    expect(total, `${parent.id} target`).toBe(parent.target);
    const committed = kids.reduce((a, k) => a + k.committed, 0);
    expect(committed, `${parent.id} committed`).toBe(parent.committed);
  }
}

describe.each(PACKS)('enterprise layer on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);

  it('has no dangling links', () => {
    expect(assertEnterpriseLinks(edb, db)).toEqual([]);
  });

  it('SC-01: tags every brand', () => {
    for (const brand of db.brands) {
      expect(edb.brandProfiles.some((p) => p.brandId === brand.id), brand.id).toBe(true);
    }
  });

  it('SC-03: every live product launch is linked and one launch is left to demo the gate', () => {
    const launches = db.campaigns.filter((c) => c.campaignType === 'product-launch');
    const live = launches.filter((c) => c.status === 'Live');
    for (const campaign of live) {
      expect(needsProductLink(campaign, edb.campaignProducts), campaign.id).toBe(false);
    }
    expect(launches.some((c) => needsProductLink(c, edb.campaignProducts))).toBe(true);
  });

  it('SC-11: every cascade roll-up equals the sum of its children', () => {
    childSumsHold(resolveCascade(edb.cascadeNodes));
  });

  it('keeps roll-ups exact after a target override', () => {
    const brand = edb.cascadeNodes.find((n) => n.level === 'brand');
    if (!brand) throw new Error('no brand node');
    const resolved = resolveCascade(edb.cascadeNodes, new Map([[brand.id, 7_654_321]]));
    expect(resolved.find((n) => n.id === brand.id)?.target).toBe(7_654_321);
    childSumsHold(resolved);
  });

  it('FR-1.1.04: never exceeds six focus areas', () => {
    expect(edb.focusAreas.length).toBeLessThanOrEqual(6);
    expect(edb.focusAreas.length).toBeGreaterThan(0);
  });

  it('FR-1.1.03: every seeded goal uses a dictionary metric the brand model allows', () => {
    for (const goal of edb.goals) {
      expect(edb.kpiDefinitions.some((k) => k.id === goal.kpiId), goal.id).toBe(true);
    }
  });
});

describe('business model rules', () => {
  it('SC-01: B2C shows no accounts and B2B shows no households', () => {
    expect(showsAccounts('B2C')).toBe(false);
    expect(showsHouseholds('B2C')).toBe(true);
    expect(showsAccounts('B2B')).toBe(true);
    expect(showsHouseholds('B2B')).toBe(false);
    expect(showsAccounts('mixed')).toBe(true);
    expect(showsHouseholds('mixed')).toBe(true);
  });

  it('SC-10: a B2C brand cannot display win rate', () => {
    const names = kpisApplicableTo('B2C').map((k) => k.name);
    expect(names).not.toContain('Win rate');
    expect(names).toContain('Repeat purchase rate');
    expect(kpisApplicableTo('B2B').map((k) => k.name)).toContain('Win rate');
  });

  it('SC-07: every dictionary KPI carries a unit label', () => {
    for (const kpi of getEnterpriseDB('default').kpiDefinitions) {
      expect(kpiUnitLabel(kpi), kpi.name).not.toBe('');
    }
  });

  it('SC-09: a B2C brand cannot select a trade show', () => {
    const edb = getEnterpriseDB('default');
    const tradeShow = edb.channelProfiles.find((c) => c.kind === 'trade-show');
    if (!tradeShow) throw new Error('no trade show channel');
    expect(businessModelOf('BRD-003', edb)).toBe('B2C');
    expect(channelAppliesTo(tradeShow, 'B2C')).toBe(false);
    expect(channelAppliesTo(tradeShow, 'B2B')).toBe(true);
  });

  it('FR-5.1.01: every channel has a PESO class', () => {
    for (const channel of getEnterpriseDB('default').channelProfiles) {
      expect(channel.peso, channel.name).toBeTruthy();
    }
  });
});

describe('M1.1 guards', () => {
  it('splitExact always adds up to the total', () => {
    expect(splitExact(100_000, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100_000);
    expect(splitExact(1_234_567, [3, 5, 7, 11]).reduce((a, b) => a + b, 0)).toBe(1_234_567);
    expect(splitExact(9_000, [0, 0]).reduce((a, b) => a + b, 0)).toBe(9_000);
  });

  it('FR-1.1.02: a gap is red only beyond the threshold', () => {
    expect(isGapBreached(100, 96, DEFAULT_GAP_THRESHOLD_PCT)).toBe(false);
    expect(isGapBreached(100, 95, DEFAULT_GAP_THRESHOLD_PCT)).toBe(false);
    expect(isGapBreached(100, 94, DEFAULT_GAP_THRESHOLD_PCT)).toBe(true);
  });

  it('FR-1.1.01: an unknown brand code names the row and the valid codes', () => {
    const csv = 'brand_code,metric,period,target\nBRD-001,revenue,FY2026,100\nBRD-999,revenue,FY2026,100';
    const { rows } = parseTargetCsv(csv, ['BRD-001', 'BRD-002']);
    expect(rows[0].error).toBeUndefined();
    expect(rows[1].error).toContain('Row 3');
    expect(rows[1].error).toContain('BRD-001, BRD-002');
  });

  it('STRAT-001: refuses a row for a year other than the live plan year, so the cascade keeps its target', () => {
    /* Meridian's clock is 2026-10-31: the live plan is FY2026. */
    const planYear = livePlanYear(packClock('cpg'));
    expect(planYear).toBe('FY2026');
    const db = getPackDB('cpg');
    const codes = db.brands.map((b) => b.id);
    expect(codes).toContain('BRD-001');

    const { rows } = parseTargetCsv('brand_code,metric,period,target\nBRD-001,revenue,FY2027,48000000', codes, planYear);
    expect(rows[0].error).toBe('Row 2: period FY2027 is not the current plan year FY2026.');
    /* What the page imports: the rows without an error. None, so "Import 0 targets". */
    expect(rows.filter((r) => !r.error)).toHaveLength(0);

    /* No override is written, so the company target stays where the plan has it. */
    const company = getEnterpriseDB('cpg').cascadeNodes.find((n) => n.level === 'company');
    expect(company?.target).toBe(51_900_000);
  });

  it('STRAT-001: accepts the live plan year, in any case, and nothing else', () => {
    const header = 'brand_code,metric,period,target';
    const { rows } = parseTargetCsv(
      [header, 'BRD-001,revenue,FY2026,100', 'BRD-001,revenue,fy2026,100', 'BRD-001,revenue,FY2025,100', 'BRD-001,revenue,FY2026-H2,100'].join('\n'),
      ['BRD-001'],
      'FY2026',
    );
    expect(rows.map((r) => r.error ?? 'ready')).toEqual([
      'ready',
      'ready',
      'Row 4: period FY2025 is not the current plan year FY2026.',
      'Row 5: period FY2026-H2 is not the current plan year FY2026.',
    ]);
    expect(rows[1].values.period).toBe('FY2026');
  });

  it('STRAT-001: the plan year defaults to the demo clock', () => {
    const { rows } = parseTargetCsv(`brand_code,metric,period,target\nBRD-001,revenue,${livePlanYear()},100`, ['BRD-001']);
    expect(rows[0].error).toBeUndefined();
  });

  it('FR-1.1.01: rejects a file with a missing column', () => {
    expect(parseTargetCsv('brand_code,metric\nBRD-001,revenue', ['BRD-001']).fileError).toContain(
      'period',
    );
  });

  it('FR-1.1.03: a goal without an owner is blocked with an inline error', () => {
    const errors = validateGoalDraft({
      title: 'Grow trial',
      ownerStakeholderId: '',
      kpiId: 'KPD-005',
      targetValue: 6,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      focusAreaId: 'FOC-001',
    });
    expect(errors.ownerStakeholderId).toBeTruthy();
    expect(Object.keys(errors)).toHaveLength(1);
  });

  it('FR-1.1.03: a free-text metric is refused', () => {
    const errors = validateGoalDraft({
      title: 'Grow trial',
      ownerStakeholderId: 'STK-001',
      kpiId: 'made up',
      targetValue: 6,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      focusAreaId: 'FOC-001',
    });
    expect(errors.kpiId).toBeTruthy();
  });

  it('FR-1.1.04: spend shares add up and unlinked spend stays visible', () => {
    const db = getPackDB('default');
    const rows = spendByFocusArea(db, getEnterpriseDB('default').focusAreas);
    const total = db.campaigns.reduce((a, c) => a + c.budgetAllocation, 0);
    expect(rows.reduce((a, r) => a + r.spend, 0)).toBe(total);
    expect(rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1);
    expect(rows.some((r) => r.focusAreaId === UNLINKED_FOCUS_ID)).toBe(true);
  });

  it('FR-1.1.04: spend follows plan-line actuals when they exist', () => {
    const db = getPackDB('default');
    const { focusAreas, intakeRequests } = getEnterpriseDB('default');
    const linked = db.campaigns.find((c) => c.strategyId === focusAreas[0].strategyId);
    if (!linked) throw new Error('no linked campaign');
    const rows = spendByFocusArea(
      db,
      focusAreas,
      [
        { campaignId: linked.id, actuals: { Jan: 100, Feb: 50 } },
        { requestId: intakeRequests[0].id, actuals: { Jan: 50 } },
        { requestId: 'REQ-NONE', actuals: { Jan: 25 } },
      ],
      intakeRequests,
    );
    expect(rows.find((r) => r.focusAreaId === focusAreas[0].id)?.spend).toBeGreaterThanOrEqual(150);
    expect(rows.find((r) => r.focusAreaId === UNLINKED_FOCUS_ID)?.spend).toBe(25);
    expect(rows.reduce((a, r) => a + r.spend, 0)).toBe(225);
  });

  it('FR-1.1.06: a scenario never changes the live cascade', () => {
    const nodes = getEnterpriseDB('default').cascadeNodes;
    const before = JSON.stringify(nodes);
    resolveCascade(nodes, new Map([['CAS-ROOT', 99_000_000]]));
    expect(JSON.stringify(nodes)).toBe(before);
  });

  it('SC-03: the campaign gate refuses to activate a launch with no product', () => {
    const input = { startDate: '2026-01-01', endDate: '2026-12-31', hasPendingApproval: false };
    expect(transitionBlockReason('Approved', 'Live', { ...input, productLinkMissing: true })).toContain(
      'product link',
    );
    expect(transitionBlockReason('Approved', 'Live', input)).toBeNull();
  });

  it('FR-1.1.04: removal is blocked by live requests and lists them', () => {
    const { intakeRequests } = getEnterpriseDB('default');
    const open = intakeRequests.find((r) => r.status === 'Submitted');
    if (!open) throw new Error('no submitted request');
    const blockers = requestsBlockingFocusRemoval(open.focusAreaId, intakeRequests);
    expect(blockers.map((r) => r.id)).toContain(open.id);
    expect(requestsBlockingFocusRemoval('FOC-NONE', intakeRequests)).toEqual([]);
  });
});
