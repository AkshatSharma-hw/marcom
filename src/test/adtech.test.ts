/**
 * M7.3 AdTech and Programmatic Activation: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { act, createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { fmtMoney, getAccountsSeed } from '@/data/enterprise/accounts';
import {
  ADTECH_COLLECTIONS,
  ADTECH_ROLE_NOTE,
  AGENCY_BUYER_ROLE,
  BUY_CHANNEL_KIND,
  CLICK_LOOKBACK_DAYS,
  INVOICE_REVIEWER_ROLE,
  INVOICE_TOLERANCE_PCT,
  MATCH_RATE_THRESHOLD_PCT,
  MEDIA_BUDGET_APPROVER_ROLE,
  PACE_TOLERANCE_PCT,
  PROGRAMMATIC_SPECIALIST_ROLE,
  TRACKING_SOURCE,
  activationBlockers,
  adDestinations,
  adtechTiles,
  approvalVerdict,
  assertAdtechLinks,
  budgetVerdict,
  buyTypesFor,
  canDecideBudget,
  canEditControls,
  canReviewInvoices,
  canSetUpLine,
  canUploadAudience,
  classifyConversion,
  committedElsewhere,
  conversionSummary,
  conversionUnitLabel,
  deliverableSpend,
  emptyLineDraft,
  feedState,
  fundingForBuy,
  fundingOptions,
  fundingProblem,
  getAdtechSeed,
  ingestConversion,
  invoiceCheck,
  isBelowMatchThreshold,
  lineFigures,
  lineInScope,
  linesVisibleTo,
  matchWarning,
  monitorDate,
  monitorRows,
  paceReading,
  personaAudience,
  personaOptions,
  personaRule,
  planBudgetChange,
  planNewLine,
  programForCampaign,
  ruleForLine,
  simulateDay,
  spentToDate,
  uploadAudience,
  uploadEnforcementEntry,
  uploadEntryId,
  uploadRows,
  validateBidRule,
  validateBudgetChange,
  validateControls,
  validateLineDraft,
  type AdClick,
  type BuyType,
  type AdDailyFact,
  type AdtechAccess,
  type AudienceUpload,
  type BidRule,
  type BudgetChange,
  type ConversionRecord,
  type ControlsDraft,
  type LineDraft,
  type MediaInvoice,
  type MediaLine,
  type ResolvedRule,
} from '@/data/enterprise/adtech';
import { profileJourneys } from '@/data/enterprise/attribution';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  CHANNEL_COLLECTIONS,
  LINE_REOPENED,
  approvedLines,
  approvedMaximum,
  getChannelsSeed,
  hasErrors,
  type ChannelLine,
} from '@/data/enterprise/channels';
import {
  DATA_COLLECTIONS,
  consentDecision,
  getCustomerDataSeed,
  type ConsentRecord,
  type Connector,
  type EnforcementLogEntry,
} from '@/data/enterprise/customerData';
import {
  CUSTOMER_COLLECTIONS,
  getCustomersSeed,
  graphConsent,
  type AudienceContext,
  type CdpAudience,
} from '@/data/enterprise/customers';
import { getLoopSeed, type Program } from '@/data/enterprise/loop';
import { getPackDB, getSeedDB } from '@/data/seed';
import { storeRows } from './sweep/orgMount';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { agencyScopeForRole } from '@/lib/agencyScope';
import type { DemoPackId } from '@/lib/demoPack';
import { fmtDateShort } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AdtechPage from '@/pages/AdtechPage';
import { AdtechControls, DemoControls } from '@/components/admin/DemoControls';
import { useAuditTrail, useCollection, type AuditEntry, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const NO_ENTRIES: EnforcementLogEntry[] = [];

const contextFor = (pack: DemoPackId, consent?: ConsentRecord[]): AudienceContext => {
  const base = getCustomerDataSeed(pack);
  const { accounts, contacts } = getAccountsSeed(pack);
  return {
    pack,
    individuals: base.individuals,
    relationships: base.relationships,
    consent: graphConsent(consent ?? base.consent, getCustomersSeed(pack).merges),
    notices: base.notices,
    accounts,
    contacts,
  };
};

const line = (fields: Partial<MediaLine> = {}): MediaLine => ({
  id: 'L1',
  name: 'Line',
  brandId: 'B1',
  campaignId: 'C1',
  channelId: 'CH1',
  buyType: 'Programmatic',
  productId: '',
  audienceId: '',
  budget: 1000,
  flightStart: '2026-08-01',
  flightEnd: '2026-08-10',
  status: 'Active',
  bidStrategy: 'Fixed CPM',
  bidAmount: 10,
  dailyCap: 200,
  frequencyCap: 5,
  ownerStakeholderId: 'S1',
  ...fields,
});

const channelLine = (fields: Partial<ChannelLine> = {}): ChannelLine => ({
  id: 'CL1',
  brandId: 'B1',
  segmentId: 'SEG1',
  stage: 'conversion',
  channelId: 'CH1',
  personaId: '',
  weight: 1,
  budget: 1000,
  hypothesis: 'H',
  criteria: [],
  reviewDate: '2026-09-01',
  status: 'Approved',
  approverStakeholderId: 'S1',
  approvedOn: '2026-07-01',
  ...fields,
});

const fact = (fields: Partial<AdDailyFact> = {}): AdDailyFact => ({
  id: 'F1',
  lineId: 'L1',
  brandId: 'B1',
  date: '2026-08-01',
  spend: 100,
  impressions: 1000,
  clicks: 10,
  ...fields,
});

const program = (fields: Partial<Program> = {}): Program => ({
  id: 'P1',
  name: 'Program one',
  brandId: 'B1',
  businessUnitId: 'BU1',
  ownerStakeholderId: 'S1',
  campaignIds: ['C1'],
  budget: 1000,
  reviewDate: '2026-09-01',
  status: 'Active',
  criteria: [],
  ...fields,
});

const bidRule = (fields: Partial<BidRule> = {}): BidRule => ({
  id: 'BID-P1',
  programId: 'P1',
  maxBid: 20,
  maxDailyCap: 300,
  maxFrequency: 8,
  strategies: ['Fixed CPM', 'Target CPA'],
  ...fields,
});

const resolved = (rule: Partial<BidRule> = {}): ResolvedRule => ({ program: program(), rule: bidRule(rule) });
const controls = (fields: Partial<ControlsDraft> = {}): ControlsDraft => ({
  strategy: 'Fixed CPM',
  bid: '10',
  dailyCap: '100',
  frequencyCap: '5',
  ...fields,
});

const budgetCtx = (lines: MediaLine[] = [], channelLines: ChannelLine[] = [channelLine()], changes: BudgetChange[] = []) => ({
  channelLines,
  mediaLines: lines,
  changes,
});
const target = { brandId: 'B1', channelId: 'CH1', currency: 'USD' };

const access = (fields: Partial<AdtechAccess> = {}): AdtechAccess => ({
  role: 'Campaign Manager',
  actorBrandIds: ['B1'],
  agency: null,
  ...fields,
});

describe('ADT-003: Meridian media lines are funded from their own paid channel', () => {
  const seed = getAdtechSeed('cpg');
  const { channels } = getChannelCreativeSeed('cpg');
  const channelOf = (id: string) => channels.find((c) => c.id === id);
  const OWN_CHANNEL: Partial<Record<BuyType, string>> = {
    Programmatic: 'Programmatic display',
    'Retail media': 'Retail media',
    Social: 'Paid and organic social',
  };

  it('no line reads Direct mail or Affiliate, and each reads its own paid channel', () => {
    expect(seed.lines.length).toBeGreaterThan(0);
    for (const l of seed.lines) {
      const channel = channelOf(l.channelId);
      expect(channel?.name, l.id).not.toMatch(/^(Direct mail|Affiliate)$/);
      expect(channel?.peso, l.id).toBe('Paid');
      expect(channel?.kind, l.id).toBe(BUY_CHANNEL_KIND[l.buyType]);
      if (OWN_CHANNEL[l.buyType]) expect(channel?.name, l.id).toBe(OWN_CHANNEL[l.buyType]);
    }
    /* ADT-004: Meridian sells through retailers, so no brand buys account-based ads. */
    expect(new Set(seed.lines.map((l) => l.buyType))).toEqual(new Set(['Programmatic', 'Retail media', 'Social']));
  });

  it('each line sits inside the approved maximum of its own channel', () => {
    const plan = getChannelsSeed('cpg').lines;
    for (const l of seed.lines) {
      expect(fundingOptions(plan, channels, l.brandId).map((o) => o.channelId), l.id).toContain(l.channelId);
      const held = seed.lines.filter((x) => x.brandId === l.brandId && x.channelId === l.channelId);
      expect(held.reduce((n, x) => n + x.budget, 0)).toBeLessThanOrEqual(approvedMaximum(plan, l.brandId, l.channelId));
    }
  });

  it('a conversion return, and Attribution after it, credits the paid channel of its line', () => {
    expect(seed.conversions.length).toBeGreaterThan(0);
    for (const c of seed.conversions) {
      const line = seed.lines.find((l) => l.id === c.lineId);
      expect(c.channelId, c.id).toBe(line?.channelId);
    }
    const periods = [...new Set(seed.conversions.map((c) => `${c.at.slice(0, 4)}-Q${Math.floor((Number(c.at.slice(5, 7)) - 1) / 3) + 1}`))];
    const journeys = periods.flatMap((periodId) =>
      profileJourneys(
        { db: getPackDB('cpg'), channels, purchases: [], conversions: seed.conversions, relationships: [], pack: 'cpg', currencyOf: () => 'USD' },
        periodId,
      ),
    );
    const fromAds = journeys.filter((j) => j.source === 'AdTech conversion');
    expect(fromAds.length).toBeGreaterThan(0);
    for (const j of fromAds) {
      const credited = channelOf(j.touches[j.touches.length - 1].channelId);
      expect(credited?.name, j.id).toMatch(/^(Programmatic display|Retail media|Paid and organic social|Account-based marketing)$/);
    }
  });
});

describe.each(PACKS)('M7.3 seed on the %s pack', (pack) => {
  const seed = getAdtechSeed(pack);
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const channelSeed = getChannelsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const { programs } = getLoopSeed(pack);
  const asOf = monitorDate(seed.dailyFacts);
  const started = seed.lines.filter((l) => l.status !== 'Draft');

  it('is memoised and every link resolves', () => {
    expect(getAdtechSeed(pack)).toBe(seed);
    expect(seed.lines.length).toBeGreaterThan(0);
    expect(assertAdtechLinks(seed, db, channels, programs)).toEqual([]);
  });

  it('reads in the language of its own pack', () => {
    for (const l of seed.lines) {
      const campaign = db.campaigns.find((c) => c.id === l.campaignId);
      expect(l.name.startsWith(campaign?.name ?? '?')).toBe(true);
      expect(campaign?.brandId).toBe(l.brandId);
    }
  });

  it('FR-7.3.01: every line draws on an approved paid line and holds no more than its maximum', () => {
    for (const l of seed.lines) {
      const options = fundingOptions(channelSeed.lines, channels, l.brandId);
      expect(options.map((o) => o.channelId)).toContain(l.channelId);
    }
    const pairs = [...new Set(seed.lines.map((l) => `${l.brandId}|${l.channelId}`))];
    for (const pair of pairs) {
      const [brandId, channelId] = pair.split('|');
      const held = seed.lines.filter((l) => l.brandId === brandId && l.channelId === channelId);
      const asked = seed.budgetChanges.filter((c) => c.status === 'Pending' && held.some((l) => l.id === c.lineId));
      const sum = held.reduce((n, l) => n + l.budget, 0) + asked.reduce((n, c) => n + c.toAmount - c.fromAmount, 0);
      expect(sum).toBeLessThanOrEqual(approvedMaximum(channelSeed.lines, brandId, channelId));
    }
  });

  it('seeds a budget change waiting for the paid media lead, and it fits the line', () => {
    const pending = seed.budgetChanges.filter((c) => c.status === 'Pending');
    expect(pending).toHaveLength(1);
    const target = seed.lines.find((l) => l.id === pending[0].lineId) as MediaLine;
    const ctx = { channelLines: channelSeed.lines, mediaLines: seed.lines, changes: seed.budgetChanges };
    expect(approvalVerdict(pending[0], target, ctx, 'USD').allowed).toBe(true);
  });

  it('scenario coverage: a brand buys the media its business model buys', () => {
    for (const l of seed.lines) {
      expect(buyTypesFor(businessModelOf(l.brandId, edb))).toContain(l.buyType);
    }
    const allowed = seed.lines.filter((l) => businessModelOf(l.brandId, edb) === 'B2B');
    for (const l of allowed) expect(['Account-based ads', 'Professional networks']).toContain(l.buyType);
  });

  it('scenario coverage: product feeds run per product, and retail media has one', () => {
    expect(seed.feeds.map((f) => f.productId).sort()).toEqual(edb.products.map((p) => p.id).sort());
    for (const l of seed.lines.filter((x) => x.buyType === 'Retail media')) {
      expect(feedState(edb.products.find((p) => p.id === l.productId))).toBe('Live');
    }
  });

  it('FR-7.3.02: seeds one audience under the match threshold and one over it', () => {
    const done = seed.uploads.filter((u) => u.status === 'Completed');
    expect(done.some(isBelowMatchThreshold)).toBe(true);
    expect(done.some((u) => !isBelowMatchThreshold(u))).toBe(true);
  });

  it('FR-X1.03: no seeded upload holds a person without ads consent', () => {
    const ctx = contextFor(pack);
    const regionOf = (id: string) => ctx.individuals.find((p) => p.id === id)?.regionId as string;
    for (const upload of seed.uploads) {
      for (const individualId of upload.uploadedIds) {
        const decision = consentDecision(
          { individualId, brandId: upload.brandId, channel: 'ads', market: regionOf(individualId) },
          ctx.consent,
          ctx.notices,
          ctx.relationships,
        );
        expect(decision.allowed).toBe(true);
      }
      expect(upload.uploaded + upload.removedForConsent).toBe(upload.status === 'Failed' ? upload.removedForConsent : upload.checked);
    }
  });

  it('FR-7.3.03: seeded controls sit inside their program guardrails', () => {
    for (const l of seed.lines) {
      const rule = ruleForLine(l, programs, seed.bidRules);
      if (!rule) continue;
      expect(hasErrors(validateControls(
        { strategy: l.bidStrategy, bid: String(l.bidAmount), dailyCap: String(l.dailyCap), frequencyCap: String(l.frequencyCap) },
        l,
        rule,
        'USD',
      ))).toBe(false);
    }
    expect(seed.bidRules.map((r) => r.programId).sort()).toEqual(
      programs.filter((p) => p.status !== 'Closed').map((p) => p.id).sort(),
    );
  });

  it('FR-7.3.04: seeds exactly one line over pace and one under, the rest on pace', () => {
    const rows = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'flight', asOf);
    expect(rows.filter((r) => r.pace.state === 'Over pace')).toHaveLength(1);
    expect(rows.filter((r) => r.pace.state === 'Under pace')).toHaveLength(1);
    expect(rows.filter((r) => r.pace.state === 'On pace')).toHaveLength(rows.length - 2);
    expect(rows.every((r) => r.line.status !== 'Draft')).toBe(true);
  });

  it('the over-pace line has a guardrail to work inside', () => {
    const rows = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'flight', asOf);
    const over = rows.find((r) => r.pace.state === 'Over pace') as (typeof rows)[number];
    expect(ruleForLine(over.line, programs, seed.bidRules)).not.toBeNull();
  });

  it('seeded delivery stays under every cap and budget', () => {
    for (const l of started) {
      const days = seed.dailyFacts.filter((f) => f.lineId === l.id);
      expect(days.length).toBeGreaterThan(0);
      expect(days.every((f) => f.spend <= l.dailyCap)).toBe(true);
      expect(spentToDate(l.id, seed.dailyFacts)).toBeLessThanOrEqual(l.budget);
      expect(days.every((f) => f.date < TODAY && f.date >= l.flightStart)).toBe(true);
    }
    const drafts = seed.lines.filter((l) => l.status === 'Draft');
    expect(seed.dailyFacts.some((f) => drafts.some((l) => l.id === f.lineId))).toBe(false);
  });

  it('FR-7.3.05: kind is always the classifier output, and both kinds are seeded', () => {
    expect(seed.conversions.length).toBeGreaterThan(0);
    for (const c of seed.conversions) {
      expect(c.kind).toBe(classifyConversion(c, seed.clicks));
      expect(c.source).toBe(TRACKING_SOURCE);
    }
    const summary = conversionSummary(seed.conversions);
    expect(summary.viewThrough).toBeGreaterThan(0);
    expect(summary.clickThrough).toBeGreaterThan(0);
  });

  it('FR-7.3.05: an event claiming a click the log never saw is still a view-through', () => {
    const stale = seed.conversions.filter((c) => c.clickId && !seed.clicks.some((k) => k.id === c.clickId));
    expect(stale.length).toBeGreaterThan(0);
    expect(stale.every((c) => c.kind === 'View-through')).toBe(true);
  });

  it('SC-07: B2B conversions count accounts, the rest count individuals', () => {
    for (const c of seed.conversions) {
      expect(c.unit).toBe(businessModelOf(c.brandId, edb) === 'B2B' ? 'account' : 'individual');
    }
  });

  it('the monitor reads conversions from the records M8.1 reads', () => {
    for (const l of started) {
      const figures = lineFigures(l.id, seed.dailyFacts, seed.conversions, 'flight', asOf);
      expect(figures.conversions).toBe(seed.conversions.filter((c) => c.lineId === l.id).length);
    }
  });

  it('gives the agency buyer at least one line, and only its own campaigns', () => {
    const agency = agencyScopeForRole(db, AGENCY_BUYER_ROLE);
    const rows = linesVisibleTo(seed.lines, access({ role: AGENCY_BUYER_ROLE, agency }), db.brands);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((l) => agency?.campaignIds.has(l.campaignId))).toBe(true);
  });

  it('seeds a bill above tolerance for finance to find', () => {
    const checks = seed.invoices.map((i) => invoiceCheck(i, seed.dailyFacts));
    expect(checks.filter((c) => c.aboveTolerance)).toHaveLength(1);
    expect(seed.invoices.some((i) => i.status === 'Awaiting review')).toBe(true);
  });

  it('every tile carries a unit, a period and a source', () => {
    const rows = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'flight', asOf);
    const tiles = adtechTiles({ rows, conversions: seed.conversions, asOf, edb });
    expect(tiles).toHaveLength(5);
    for (const tile of tiles) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.periodLabel).toContain(fmtDateShort(asOf));
      expect(tile.sourceLabel).toMatch(/simulated/i);
    }
  });
});


/* XC-004: pausing a live line is confirmed with a reason. */
function confirmPause(reason = 'Over pace on the test day.') {
  const box = within(screen.getByTestId('decision-confirm'));
  fireEvent.change(box.getByLabelText('Reason (required)'), { target: { value: reason } });
  fireEvent.click(box.getByRole('button', { name: 'Pause' }));
}

describe('KPI tiles', () => {
  const edb = getEnterpriseDB('default');
  const brandId = edb.brandProfiles[0].brandId;
  const tileFor = (spent: number) => {
    const l = line({ brandId, flightStart: '2026-08-01', flightEnd: '2026-08-10', budget: 1000 });
    const facts = [fact({ brandId, date: '2026-08-05', spend: spent })];
    const rows = monitorRows([l], facts, [], 'flight', '2026-08-05');
    return adtechTiles({ rows, conversions: [], asOf: '2026-08-05', edb })[0];
  };

  it('holds spend against plan to date, so the badge and the target agree', () => {
    expect(tileFor(500)).toMatchObject({ status: 'On track', targetText: fmtMoney(500, 'USD') });
    expect(tileFor(600).status).toBe('At risk');
  });

  it('has nothing to say with no lines', () => {
    expect(adtechTiles({ rows: [], conversions: [], asOf: TODAY, edb })[0].status).toBe('No data yet');
  });
});

describe('FR-7.3.01 budget rule', () => {
  it('rejects a budget above the approved line and shows the maximum', () => {
    const verdict = budgetVerdict(1001, budgetCtx(), target);
    expect(verdict.allowed).toBe(false);
    expect(verdict.maximum).toBe(1000);
    expect(verdict.message).toContain(fmtMoney(1000, 'USD'));
    expect(verdict.message).toMatch(/^Rejected/);
  });

  it('allows a budget exactly on the line', () => {
    expect(budgetVerdict(1000, budgetCtx(), target).allowed).toBe(true);
  });

  it('shares one maximum across every line on the channel', () => {
    const ctx = budgetCtx([line({ budget: 700 })]);
    expect(budgetVerdict(301, ctx, target).allowed).toBe(false);
    expect(budgetVerdict(300, ctx, target).allowed).toBe(true);
    expect(budgetVerdict(301, ctx, target).message).toContain(fmtMoney(300, 'USD'));
  });

  it('does not count the line being changed against itself', () => {
    const ctx = budgetCtx([line({ budget: 700 })]);
    expect(budgetVerdict(1000, ctx, { ...target, lineId: 'L1' }).allowed).toBe(true);
  });

  it('holds what a pending change is asking for', () => {
    const pending = planBudgetChange({ id: 'X', line: line({ budget: 400 }), toAmount: 900, reason: 'r', role: 'Campaign Manager', actorId: 'S1' }).change;
    const ctx = budgetCtx([line({ budget: 400 })], undefined, [pending]);
    expect(committedElsewhere(ctx, 'B1', 'CH1')).toBe(900);
    expect(budgetVerdict(101, ctx, target).allowed).toBe(false);
  });

  it('sums every approved line of the channel, and ignores drafts', () => {
    const lines = [channelLine(), channelLine({ id: 'CL2', budget: 500 }), channelLine({ id: 'CL3', budget: 900, status: 'Draft' })];
    expect(budgetVerdict(1500, budgetCtx([], lines), target).allowed).toBe(true);
    expect(budgetVerdict(1501, budgetCtx([], lines), target).allowed).toBe(false);
  });

  it('a channel with no approved line funds nothing', () => {
    const verdict = budgetVerdict(1, budgetCtx([], [channelLine({ status: 'Draft' })]), target);
    expect(verdict.allowed).toBe(false);
    expect(verdict.message).toMatch(/no approved line/);
  });

  it('offers only paid channels with an approved line', () => {
    const channels = [
      { id: 'CH1', name: 'Paid', peso: 'Paid' as const },
      { id: 'CH2', name: 'Owned', peso: 'Owned' as const },
      { id: 'CH3', name: 'Planned', peso: 'Paid' as const },
    ];
    const lines = [channelLine(), channelLine({ id: 'CL2', channelId: 'CH2' }), channelLine({ id: 'CL3', channelId: 'CH3', status: 'Draft' })];
    expect(fundingOptions(lines, channels, 'B1')).toEqual([{ channelId: 'CH1', name: 'Paid', maximum: 1000 }]);
  });

  it('flags a running line when the plan line behind it is reopened', () => {
    const l = line();
    expect(fundingProblem(l, budgetCtx([l]), 'USD')).toBeNull();
    const reopened = budgetCtx([l], [channelLine({ ...LINE_REOPENED })]);
    expect(fundingProblem(l, reopened, 'USD')).toMatch(/no longer approved/);
  });

  it('flags lines that hold more than a shrunken maximum', () => {
    const l = line({ budget: 900 });
    expect(fundingProblem(l, budgetCtx([l], [channelLine({ budget: 800 })]), 'USD')).toContain(fmtMoney(800, 'USD'));
  });

  const ctxForDraft = (lines: MediaLine[] = []) => ({
    ...budgetCtx(lines),
    campaigns: [{ id: 'C1', brandId: 'B1', startDate: '2026-08-01', endDate: '2026-09-01' }],
    model: 'B2C' as const,
    currency: 'USD',
    liveFeedProductIds: ['PR1'],
  });
  const draft = (fields: Partial<LineDraft> = {}): LineDraft => ({
    ...emptyLineDraft('B1'),
    name: 'New line',
    campaignId: 'C1',
    channelId: 'CH1',
    buyType: 'Programmatic',
    budget: '500',
    flightStart: '2026-08-02',
    flightEnd: '2026-08-20',
    ...fields,
  });

  it('accepts a complete line', () => {
    expect(hasErrors(validateLineDraft(draft(), ctxForDraft()))).toBe(false);
  });

  it('puts the rejection next to the budget field', () => {
    const errors = validateLineDraft(draft({ budget: '1500' }), ctxForDraft());
    expect(errors.budget).toContain(fmtMoney(1000, 'USD'));
  });

  it('refuses a buy type the brand does not buy', () => {
    expect(validateLineDraft(draft({ buyType: 'Account-based ads' }), ctxForDraft()).buyType).toMatch(/does not apply/);
  });

  it('needs a live feed for retail media', () => {
    expect(validateLineDraft(draft({ buyType: 'Retail media' }), ctxForDraft()).productId).toMatch(/live feed/);
    expect(hasErrors(validateLineDraft(draft({ buyType: 'Retail media', productId: 'PR1' }), ctxForDraft()))).toBe(false);
  });

  it('ADT-003: funds a buy from its own channel when the plan approves one, and leaves other plans alone', () => {
    const channels = [
      { id: 'CH1', name: 'Direct mail', kind: 'direct-mail', peso: 'Paid' as const },
      { id: 'CH2', name: 'Programmatic display', kind: 'programmatic', peso: 'Paid' as const },
    ];
    const both = { ...ctxForDraft(), channelLines: [channelLine(), channelLine({ id: 'CL2', channelId: 'CH2' })], channels };
    expect(validateLineDraft(draft(), both).channelId).toBe('Fund a programmatic line from Programmatic display.');
    expect(hasErrors(validateLineDraft(draft({ channelId: 'CH2' }), both))).toBe(false);
    /* A plan with no programmatic channel approved keeps what it funds from. */
    expect(hasErrors(validateLineDraft(draft(), { ...ctxForDraft(), channels }))).toBe(false);
    expect(fundingForBuy(fundingOptions(both.channelLines, channels, 'B1'), channels, 'Social')).toEqual([]);
  });

  it('keeps the flight inside the campaign', () => {
    expect(validateLineDraft(draft({ flightEnd: '2026-09-30' }), ctxForDraft()).flightEnd).toMatch(/inside the campaign/);
    expect(validateLineDraft(draft({ flightEnd: '2026-08-01' }), ctxForDraft()).flightEnd).toMatch(/before it starts/);
  });

  it('will not change a budget to below what is spent, or stack a second request', () => {
    const l = line({ budget: 600 });
    const ctx = budgetCtx([l]);
    expect(validateBudgetChange({ amount: '100', reason: 'r' }, l, 200, ctx, 'USD').amount).toMatch(/already spent/);
    expect(validateBudgetChange({ amount: '1100', reason: 'r' }, l, 0, ctx, 'USD').amount).toContain(fmtMoney(1000, 'USD'));
    expect(validateBudgetChange({ amount: '700', reason: '' }, l, 0, ctx, 'USD').reason).toBeDefined();
    const { change } = planBudgetChange({ id: 'X', line: l, toAmount: 700, reason: 'r', role: 'Campaign Manager', actorId: 'S1' });
    expect(validateBudgetChange({ amount: '800', reason: 'r' }, l, 0, budgetCtx([l], undefined, [change]), 'USD').amount).toMatch(/already waiting/);
  });

  it('the paid media lead approves; the specialist has to ask', () => {
    const asked = planBudgetChange({ id: 'X', line: line(), toAmount: 900, reason: 'r', role: PROGRAMMATIC_SPECIALIST_ROLE, actorId: 'S1' });
    expect(asked.change.status).toBe('Pending');
    expect(asked.linePatch).toBeUndefined();
    const made = planBudgetChange({ id: 'X', line: line(), toAmount: 900, reason: 'r', role: MEDIA_BUDGET_APPROVER_ROLE, actorId: 'S2' });
    expect(made.change.status).toBe('Approved');
    expect(made.change.decidedBy).toBe('S2');
    expect(made.linePatch).toEqual({ budget: 900 });
  });

  it('a new line holds nothing until its budget is approved', () => {
    const input = { draft: draft(), lineId: 'N1', changeId: 'X', actorId: 'S1', model: 'B2C' as const, resolved: resolved() };
    const asked = planNewLine({ ...input, role: PROGRAMMATIC_SPECIALIST_ROLE });
    expect(asked.line.budget).toBe(0);
    expect(asked.line.status).toBe('Draft');
    expect(asked.change).toMatchObject({ status: 'Pending', fromAmount: 0, toAmount: 500 });
    const made = planNewLine({ ...input, role: MEDIA_BUDGET_APPROVER_ROLE });
    expect(made.line.budget).toBe(500);
    expect(made.line.status).toBe('Draft');
  });

  it('a new line starts inside its guardrails', () => {
    const rule = { maxBid: 3, maxDailyCap: 10, maxFrequency: 2, strategies: ['Target CPA' as const] };
    const { line: created } = planNewLine({
      draft: draft(), lineId: 'N1', changeId: 'X', role: 'CMO', actorId: 'S1', model: 'B2C', resolved: resolved(rule),
    });
    expect(created).toMatchObject({ bidAmount: 3, dailyCap: 10, frequencyCap: 2, bidStrategy: 'Target CPA' });
  });

  it('rechecks the line at approval, because the plan can move in between', () => {
    const l = line({ budget: 400 });
    const { change } = planBudgetChange({ id: 'X', line: l, toAmount: 900, reason: 'r', role: 'Campaign Manager', actorId: 'S1' });
    expect(approvalVerdict(change, l, budgetCtx([l], undefined, [change]), 'USD').allowed).toBe(true);
    expect(approvalVerdict(change, l, budgetCtx([l], [channelLine({ budget: 800 })], [change]), 'USD').allowed).toBe(false);
  });

  it('a line starts only on a live campaign, with a budget, rules and funding', () => {
    const ctx = budgetCtx([line({ budget: 100 })]);
    const ok = { campaign: { status: 'Live' as const }, rule: resolved(), ctx, currency: 'USD' };
    expect(activationBlockers(line({ budget: 100 }), ok)).toEqual([]);
    expect(activationBlockers(line({ budget: 0 }), ok)).toContain('Starts once the budget is approved.');
    expect(activationBlockers(line({ budget: 100 }), { ...ok, campaign: { status: 'Planned' } })).toContain('Starts when the campaign goes live (now: Planned).');
    expect(activationBlockers(line({ budget: 100 }), { ...ok, rule: null })).toContain('No program rule covers this campaign: ask the Paid Media Lead.');
  });
});

describe('FR-7.3.02 and FR-X1.03 audience upload', () => {
  const pack = 'default';
  const base = getCustomerDataSeed(pack);
  const customers = getCustomersSeed(pack);
  const destinations = adDestinations(base.connectors);
  const audience = customers.audiences.find((a) => a.status === 'Active' && destinations.some((d) => a.destinationIds.includes(d.id))) as CdpAudience;
  const destination = destinations.find((d) => audience.destinationIds.includes(d.id)) as Connector;
  const run = (ctx: AudienceContext, fields: Partial<Parameters<typeof uploadAudience>[0]> = {}) =>
    uploadAudience({ id: 'UPL-900', audience, destination, ctx, model: 'B2C', ...fields });

  it('only ever uploads to ad platforms', () => {
    expect(destinations.length).toBeGreaterThan(0);
    expect(destinations.every((d) => d.category === 'Ad platform')).toBe(true);
  });

  it('removes people without ads consent and counts them', () => {
    const upload = run(contextFor(pack));
    expect(upload.removedForConsent).toBeGreaterThan(0);
    expect(upload.uploaded + upload.removedForConsent).toBe(upload.checked);
    expect(upload.uploadedIds).toHaveLength(upload.uploaded);
  });

  it('a withdrawal since the last attempt takes effect, on a retry too', () => {
    const first = run(contextFor(pack));
    const person = first.uploadedIds[0];
    const market = base.individuals.find((p) => p.id === person)?.regionId as string;
    const withdrawn: ConsentRecord = {
      id: 'CNS-T1', individualId: person, brandId: audience.brandId, channel: 'ads', market, status: 'Withdrawn',
      purpose: 'Ads', date: TODAY, source: 'Preference centre', noticeId: '', noticeVersion: 1,
    };
    const retry = run(contextFor(pack, [...base.consent, withdrawn]), { attempt: 2, retryOf: first.id });
    expect(retry.uploadedIds).not.toContain(person);
    expect(retry.removedForConsent).toBe(first.removedForConsent + 1);
    expect(retry.attempt).toBe(2);
    expect(retry.retryOf).toBe(first.id);
  });

  it('reads consent through the graph, so a withdrawal on a merged profile stops the survivor', () => {
    const merge = customers.merges.find((m) => m.status === 'Active');
    if (!merge) throw new Error('No live merge on this pack');
    const survivor = base.individuals.find((p) => p.id === merge.survivorId);
    if (!survivor) throw new Error('No survivor');
    const brandId = base.relationships.find((r) => r.individualId === survivor.id)?.brandId as string;
    const list: CdpAudience = {
      ...audience,
      brandId,
      rule: { join: 'AND', groups: [{ id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'lifecycleStage', operator: 'is', value: survivor.lifecycleStage }] }] },
    };
    const record = (fields: Partial<ConsentRecord>): ConsentRecord => ({
      id: 'CNS-T1', individualId: survivor.id, brandId, channel: 'ads', market: survivor.regionId, status: 'Granted',
      purpose: 'Ads', date: '2026-01-01', source: 'Web form', noticeId: '', noticeVersion: 1, ...fields,
    });
    const others = base.consent.filter((r) => !(r.individualId === survivor.id && r.channel === 'ads'));
    const granted = uploadAudience({ id: 'U1', audience: list, destination, model: 'B2C', ctx: contextFor(pack, [...others, record({})]) });
    expect(granted.uploadedIds).toContain(survivor.id);
    const onTwin = record({ id: 'CNS-T2', individualId: merge.mergedId, status: 'Withdrawn', date: TODAY });
    const withdrawn = uploadAudience({ id: 'U2', audience: list, destination, model: 'B2C', ctx: contextFor(pack, [...others, record({}), onTwin]) });
    expect(withdrawn.uploadedIds).not.toContain(survivor.id);
  });

  it('writes the log row the acceptance check asks for', () => {
    const upload = run(contextFor(pack));
    expect(uploadEnforcementEntry(upload, audience, destination)).toEqual({
      id: uploadEntryId('UPL-900'),
      gate: 'Ad upload',
      at: DEMO_NOW_ISO,
      brandId: audience.brandId,
      channel: 'ads',
      subject: `${audience.name} to ${destination.name}`,
      checked: upload.checked,
      removed: upload.removedForConsent,
    });
  });

  it('sends nothing when the platform fails, and says why', () => {
    const upload = run(contextFor(pack), { destination: { ...destination, status: 'Failed', lastError: 'Down' } });
    expect(upload).toMatchObject({ status: 'Failed', uploaded: 0, uploadedIds: [], failureReason: 'Down', matchRatePct: null });
    const off = run(contextFor(pack), { destination: { ...destination, enabled: false } });
    expect(off.failureCode).toBe('DESTINATION_DISABLED');
  });

  it('warns below the threshold, and not at it', () => {
    expect(isBelowMatchThreshold({ matchRatePct: MATCH_RATE_THRESHOLD_PCT })).toBe(false);
    expect(isBelowMatchThreshold({ matchRatePct: MATCH_RATE_THRESHOLD_PCT - 0.1 })).toBe(true);
    expect(isBelowMatchThreshold({ matchRatePct: null })).toBe(false);
    expect(matchWarning({ matchRatePct: 45.5 })).toBe('Match rate 45.5% is below the 60.0% threshold.');
    expect(matchWarning({ matchRatePct: 80 })).toBeNull();
  });

  it('a repeat upload reads the same match rate', () => {
    expect(run(contextFor(pack)).matchRatePct).toBe(run(contextFor(pack)).matchRatePct);
  });

  it('keeps the last success visible behind a failed attempt', () => {
    const seed = getAdtechSeed(pack);
    const rows = uploadRows(customers.audiences, destinations, seed.uploads, contextFor(pack), 1);
    const failed = rows.find((r) => r.latest?.status === 'Failed');
    expect(failed?.lastSuccess?.status).toBe('Completed');
    expect(failed?.lastSuccess?.matchRatePct).not.toBeNull();
  });

  it('an audience that has not been activated cannot go', () => {
    const rows = uploadRows(customers.audiences, destinations, [], contextFor(pack), 1);
    const draftRow = rows.find((r) => r.audience.status === 'Draft');
    expect(draftRow?.blockers).toEqual(['Activate the audience first.']);
  });

  it('builds an audience from a persona definition, under the same minimum size', () => {
    const ctx = contextFor(pack);
    const db = getPackDB(pack);
    const options = db.brands.flatMap((b) => personaOptions(b.id, db.customerPersonas, ctx).map((o) => ({ ...o, brandId: b.id })));
    const large = options.find((o) => o.members >= 10);
    const small = options.find((o) => o.members < 10);
    if (!large || !small) throw new Error('Expected personas either side of the minimum');
    const common = { id: 'CAU-900', brandName: 'Brand', ownerStakeholderId: 'S1', destinationIds: ['D1'], minimum: 10 };
    const built = personaAudience({ ...common, persona: { id: large.personaId, name: large.name }, brandId: large.brandId, members: large.members });
    expect(built.audience?.rule).toEqual(personaRule(large.personaId));
    expect(built.audience?.status).toBe('Active');
    const refused = personaAudience({ ...common, persona: { id: small.personaId, name: small.name }, brandId: small.brandId, members: small.members });
    expect(refused.audience).toBeNull();
    expect(refused.message).toMatch(/^Blocked/);
  });
});

describe('FR-7.3.03 controls', () => {
  it('blocks a bid above the guardrail, naming it', () => {
    const errors = validateControls(controls({ bid: '20.01' }), line(), resolved(), 'USD');
    expect(errors.bid).toMatch(/^Blocked/);
    expect(errors.bid).toContain('Program one');
    expect(errors.bid).toContain('$20.00');
  });

  it('allows a bid exactly on the guardrail', () => {
    expect(hasErrors(validateControls(controls({ bid: '20' }), line(), resolved(), 'USD'))).toBe(false);
  });

  it('blocks a daily cap, a frequency cap or a strategy outside the rules', () => {
    expect(validateControls(controls({ dailyCap: '301' }), line(), resolved(), 'USD').dailyCap).toMatch(/^Blocked/);
    expect(validateControls(controls({ frequencyCap: '9' }), line(), resolved(), 'USD').frequencyCap).toMatch(/^Blocked/);
    expect(validateControls(controls({ strategy: 'Maximise reach' }), line(), resolved(), 'USD').strategy).toMatch(/^Blocked/);
  });

  it('asks for sensible figures', () => {
    expect(validateControls(controls({ bid: '0' }), line(), resolved(), 'USD').bid).toBeDefined();
    expect(validateControls(controls({ bid: 'abc' }), line(), resolved(), 'USD').bid).toBeDefined();
    expect(validateControls(controls({ frequencyCap: '2.5' }), line(), resolved(), 'USD').frequencyCap).toBeDefined();
    expect(validateControls(controls({ dailyCap: '200' }), line({ budget: 100 }), resolved(), 'USD').dailyCap).toMatch(/whole budget/);
  });

  it('fails closed with no guardrail', () => {
    expect(validateControls(controls(), line(), null, 'USD').bid).toMatch(/^Blocked: no open program/);
  });

  it('reaches rules through the campaign, keyed by program, and ignores a closed program', () => {
    const rules = [bidRule()];
    expect(ruleForLine(line(), [program()], rules)?.rule.id).toBe('BID-P1');
    expect(ruleForLine(line(), [program({ status: 'Closed' })], rules)).toBeNull();
    expect(ruleForLine(line({ campaignId: 'C9' }), [program()], rules)).toBeNull();
    expect(ruleForLine(line(), [program()], [])).toBeNull();
    expect(programForCampaign([program({ status: 'Closed' }), program({ id: 'P2' })], 'C1')?.id).toBe('P2');
  });

  it('checks the rule form', () => {
    const errors = validateBidRule({ maxBid: '', maxDailyCap: '0', maxFrequency: '1.5', strategies: [] });
    expect(Object.keys(errors).sort()).toEqual(['maxBid', 'maxDailyCap', 'maxFrequency', 'strategies']);
  });
});

describe('FR-7.3.04 pacing', () => {
  const l = line({ budget: 1000, flightStart: '2026-08-01', flightEnd: '2026-08-10' });
  const asOf = '2026-08-05';

  it('reads straight-line pace', () => {
    expect(paceReading(l, 500, asOf)).toMatchObject({ expected: 500, deviationPct: 0, state: 'On pace', flagged: false });
  });

  it('highlights only past the tolerance, in either direction', () => {
    expect(PACE_TOLERANCE_PCT).toBe(15);
    expect(paceReading(l, 575, asOf)).toMatchObject({ deviationPct: 15, flagged: false, state: 'On pace' });
    expect(paceReading(l, 425, asOf)).toMatchObject({ deviationPct: -15, flagged: false, state: 'On pace' });
    expect(paceReading(l, 576, asOf)).toMatchObject({ flagged: true, state: 'Over pace' });
    expect(paceReading(l, 424, asOf)).toMatchObject({ flagged: true, state: 'Under pace' });
  });

  it('expects nothing before the flight starts', () => {
    expect(paceReading(l, 0, '2026-07-20')).toMatchObject({ deviationPct: null, state: 'Not started', flagged: false });
  });

  it('stops expecting more once the flight ends', () => {
    expect(paceReading(l, 1000, '2026-09-01')).toMatchObject({ expected: 1000, deviationPct: 0 });
  });

  it('holds spend to the cap, the budget and the approved maximum', () => {
    const input = { requested: 100, dailyCap: 200, budget: 1000, spent: 0, maximum: 1000, channelSpent: 0 };
    expect(deliverableSpend(input)).toBe(100);
    expect(deliverableSpend({ ...input, dailyCap: 60 })).toBe(60);
    expect(deliverableSpend({ ...input, spent: 970 })).toBe(30);
    expect(deliverableSpend({ ...input, channelSpent: 980 })).toBe(20);
    expect(deliverableSpend({ ...input, spent: 1000 })).toBe(0);
    expect(deliverableSpend({ ...input, maximum: 0 })).toBe(0);
  });

  it('a simulated day moves the monitor on, and paused lines deliver nothing', () => {
    const running = line({ flightStart: '2026-08-01', flightEnd: '2026-08-31', budget: 3100 });
    const paused = line({ id: 'L2', status: 'Paused', flightStart: '2026-08-01', flightEnd: '2026-08-31', budget: 1000 });
    const facts = [fact({ date: '2026-08-12', spend: 1200 })];
    const next = simulateDay({ lines: [running, paused], facts, channelLines: [channelLine({ budget: 5000 })] });
    expect(next.map((f) => f.lineId)).toEqual(['L1']);
    expect(next[0].date).toBe('2026-08-13');
    expect(monitorDate([...facts, ...next])).toBe('2026-08-13');
  });

  it('cannot spend above the line however many days run', () => {
    const seed = getAdtechSeed('default');
    const { lines: channelLines } = getChannelsSeed('default');
    let facts = seed.dailyFacts;
    for (let day = 0; day < 40; day += 1) facts = [...facts, ...simulateDay({ lines: seed.lines, facts, channelLines })];
    for (const l of seed.lines) expect(spentToDate(l.id, facts)).toBeLessThanOrEqual(l.budget);
  });

  it('a reopened plan line stops delivery', () => {
    const running = line({ flightStart: '2026-08-01', flightEnd: '2026-08-31' });
    const [next] = simulateDay({ lines: [running], facts: [], channelLines: [channelLine({ ...LINE_REOPENED })] });
    expect(next.spend).toBe(0);
  });

  it('the period filter changes the figures and leaves the pacing alone', () => {
    const seed = getAdtechSeed('default');
    const asOfDay = monitorDate(seed.dailyFacts);
    const day = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'day', asOfDay);
    const flight = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'flight', asOfDay);
    expect(day[0].figures.spend).toBeLessThan(flight[0].figures.spend);
    expect(day.map((r) => r.pace)).toEqual(flight.map((r) => r.pace));
  });
});

describe('FR-7.3.05 conversion return', () => {
  const at = '2026-08-10T12:00:00.000Z';
  const clicks: AdClick[] = [{ id: 'K1', lineId: 'L1', at: '2026-08-10T10:00:00.000Z' }];
  const conversion = (fields: Partial<Pick<ConversionRecord, 'clickId' | 'lineId' | 'at'>> = {}) => ({ clickId: 'K1', lineId: 'L1', at, ...fields });

  it('a matching click is click-through', () => {
    expect(classifyConversion(conversion(), clicks)).toBe('Click-through');
  });

  it('no matching click is view-through, in every way a match can fail', () => {
    expect(classifyConversion(conversion({ clickId: '' }), clicks)).toBe('View-through');
    expect(classifyConversion(conversion({ clickId: 'K9' }), clicks)).toBe('View-through');
    expect(classifyConversion(conversion({ lineId: 'L2' }), clicks)).toBe('View-through');
    expect(classifyConversion(conversion({ at: '2026-08-10T09:00:00.000Z' }), clicks)).toBe('View-through');
  });

  it('a click past the lookback no longer claims the conversion', () => {
    const later = new Date(Date.parse(clicks[0].at) + (CLICK_LOOKBACK_DAYS + 1) * 86_400_000).toISOString();
    expect(classifyConversion(conversion({ at: later }), clicks)).toBe('View-through');
  });

  it('classifies on the way in and stamps what M8.1 needs', () => {
    const record = ingestConversion({ id: 'CNV-9000', line: line(), clickId: '', clicks, value: 50, model: 'B2B' });
    expect(record).toMatchObject({
      kind: 'View-through', unit: 'account', brandId: 'B1', campaignId: 'C1', channelId: 'CH1', source: TRACKING_SOURCE, at: DEMO_NOW_ISO,
    });
  });

  it('counts view-through alongside click-through', () => {
    const summary = conversionSummary([{ kind: 'Click-through' }, { kind: 'View-through' }, { kind: 'View-through' }, { kind: 'View-through' }]);
    expect(summary).toEqual({ total: 4, clickThrough: 1, viewThrough: 3, viewThroughPct: 75 });
    expect(conversionSummary([]).viewThroughPct).toBe(0);
  });

  it('SC-07: the tile says what it counts', () => {
    expect(conversionUnitLabel(['B2B'])).toBe('conversions per account');
    expect(conversionUnitLabel(['B2C', 'mixed'])).toBe('conversions per individual');
    expect(conversionUnitLabel(['B2B', 'B2C'])).toBe('conversions per account or individual');
  });
});

describe('roles and scope', () => {
  const brands = [{ id: 'B1' }, { id: 'B2' }];
  const rows = [line(), line({ id: 'L2', brandId: 'B2', campaignId: 'C2' })];
  const agency = { agencyId: 'A', agencyName: 'A', campaignIds: new Set(['C2']), activityIds: new Set<string>(), contentIds: new Set<string>(), assetIds: new Set<string>() };

  it('maps the spec roles to app roles and says so', () => {
    expect(PROGRAMMATIC_SPECIALIST_ROLE).toBe('Campaign Manager');
    expect(MEDIA_BUDGET_APPROVER_ROLE).toBe('CMO');
    expect(AGENCY_BUYER_ROLE).toBe('Agency User');
    expect(INVOICE_REVIEWER_ROLE).toBe('Executive');
    expect(ADTECH_ROLE_NOTE).toMatch(/programmatic specialist/);
  });

  it('SC-04: a brand user sees only assigned brands', () => {
    expect(linesVisibleTo(rows, access(), brands).map((l) => l.id)).toEqual(['L1']);
    expect(linesVisibleTo(rows, access({ role: 'CMO', actorBrandIds: [] }), brands)).toHaveLength(2);
  });

  it('an agency sees its assigned campaigns only, and fails closed', () => {
    expect(linesVisibleTo(rows, access({ role: 'Agency User', agency }), brands).map((l) => l.id)).toEqual(['L2']);
    expect(linesVisibleTo(rows, access({ role: 'Agency User', agency: null }), brands)).toEqual([]);
  });

  it('gives each role its own rights', () => {
    expect(canSetUpLine(access(), 'B1')).toBe(true);
    expect(canSetUpLine(access(), 'B2')).toBe(false);
    expect(canSetUpLine(access({ role: 'Executive', actorBrandIds: ['B1', 'B2'] }), 'B1')).toBe(false);
    expect(canSetUpLine(access({ role: 'Agency User', agency }), 'B2')).toBe(false);
    expect(canDecideBudget('CMO')).toBe(true);
    expect(canDecideBudget('Campaign Manager')).toBe(false);
    expect(canReviewInvoices('Executive')).toBe(true);
    expect(canReviewInvoices('CMO')).toBe(false);
    expect(canEditControls(access({ role: 'Agency User', agency }), rows[1])).toBe(true);
    expect(canEditControls(access({ role: 'Agency User', agency }), rows[0])).toBe(false);
    expect(canEditControls(access({ role: 'Executive', actorBrandIds: ['B1'] }), rows[0])).toBe(false);
    expect(canUploadAudience(access(), 'B1')).toBe(true);
    expect(canUploadAudience(access(), 'B2')).toBe(false);
    expect(canUploadAudience(access({ role: 'Executive', actorBrandIds: ['B1'] }), 'B1')).toBe(false);
  });

  it('filters by brand, business unit and region through the campaign', () => {
    const campaigns = [{ id: 'C1', businessUnitId: 'U1', regionIds: ['R1'] }];
    expect(lineInScope(line(), {}, campaigns)).toBe(true);
    expect(lineInScope(line(), { brandId: 'B2' }, campaigns)).toBe(false);
    expect(lineInScope(line(), { businessUnitId: 'U1', regionId: 'R1' }, campaigns)).toBe(true);
    expect(lineInScope(line(), { businessUnitId: 'U2' }, campaigns)).toBe(false);
    expect(lineInScope(line(), { regionId: 'R2' }, campaigns)).toBe(false);
  });

  it('flags a bill past the tolerance, and not one on it', () => {
    const facts = [fact({ spend: 1000 })];
    const bill = (amount: number): Pick<MediaInvoice, 'lineId' | 'amount' | 'periodEnd'> => ({ lineId: 'L1', amount, periodEnd: '2026-08-31' });
    expect(INVOICE_TOLERANCE_PCT).toBe(2);
    expect(invoiceCheck(bill(1020), facts).aboveTolerance).toBe(false);
    expect(invoiceCheck(bill(1021), facts).aboveTolerance).toBe(true);
    expect(invoiceCheck(bill(979), facts).aboveTolerance).toBe(true);
  });

  it('reads only the days a bill covers', () => {
    const facts = [fact({ spend: 1000 }), fact({ id: 'F2', date: '2026-08-20', spend: 500 })];
    expect(invoiceCheck({ lineId: 'L1', amount: 1000, periodEnd: '2026-08-10' }, facts).delivered).toBe(1000);
  });
});

describe('the mounted page', () => {
  const seed = getAdtechSeed();
  const db = getSeedDB();
  const channelSeed = getChannelsSeed();
  const base = getCustomerDataSeed();
  const customers = getCustomersSeed();
  const { programs } = getLoopSeed();
  const asOf = monitorDate(seed.dailyFacts);
  const paced = monitorRows(seed.lines, seed.dailyFacts, seed.conversions, 'flight', asOf);
  const over = paced.find((r) => r.pace.state === 'Over pace')?.line as MediaLine;
  const under = paced.find((r) => r.pace.state === 'Under pace')?.line as MediaLine;
  const steady = paced.find((r) => !r.pace.flagged)?.line as MediaLine;
  const noRules = seed.lines.find((l) => !ruleForLine(l, programs, seed.bidRules)) as MediaLine;
  const pending = seed.budgetChanges.find((c) => c.status === 'Pending') as BudgetChange;
  const pendingLine = seed.lines.find((l) => l.id === pending.lineId) as MediaLine;
  const brandName = (id: string) => db.brands.find((b) => b.id === id)?.name as string;
  const currencyOf = (id: string) => getEnterpriseDB().brandProfiles.find((b) => b.brandId === id)?.reportingCurrency as string;

  const view = {} as {
    lines: MediaLine[];
    changes: BudgetChange[];
    uploads: AudienceUpload[];
    facts: AdDailyFact[];
    conversions: ConversionRecord[];
    invoices: MediaInvoice[];
    rules: BidRule[];
    enforcement: EnforcementLogEntry[];
    audiences: CdpAudience[];
    audit: AuditEntry[];
    channelLines: Collection<ChannelLine>;
    connectors: Collection<Connector>;
  };

  function Probe() {
    view.lines = useCollection<MediaLine>(ADTECH_COLLECTIONS.lines, seed.lines).records;
    view.changes = useCollection<BudgetChange>(ADTECH_COLLECTIONS.budgetChanges, seed.budgetChanges).records;
    view.uploads = useCollection<AudienceUpload>(ADTECH_COLLECTIONS.uploads, seed.uploads).records;
    view.facts = useCollection<AdDailyFact>(ADTECH_COLLECTIONS.dailyFacts, seed.dailyFacts).records;
    view.conversions = useCollection<ConversionRecord>(ADTECH_COLLECTIONS.conversions, seed.conversions).records;
    view.invoices = useCollection<MediaInvoice>(ADTECH_COLLECTIONS.invoices, seed.invoices).records;
    view.rules = useCollection<BidRule>(ADTECH_COLLECTIONS.bidRules, seed.bidRules).records;
    view.enforcement = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_ENTRIES).records;
    view.audiences = useCollection<CdpAudience>(CUSTOMER_COLLECTIONS.audiences, customers.audiences).records;
    view.channelLines = useCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, channelSeed.lines);
    view.connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, base.connectors);
    view.audit = useAuditTrail();
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  /** Report R08: every seeded incident's freeze lifted, for the tests about resuming itself. */
  const liftEveryFreeze = () =>
    storeRows(
      'crisisIncidents',
      getSeedDB().crisisIncidents.map((i) => ({ ...i, freezeLift: { byStakeholderId: 'STK-001', at: TODAY, reason: 'Lifted for the test' } })),
    );

  const mount = (path = '/adtech', role: AppRole = 'CMO', scope: Scope = {}, withDemoControls: boolean | 'adtech' = false) => {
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
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(AdtechPage) }), h(Probe), withDemoControls === 'adtech' ? h(AdtechControls) : withDemoControls ? h(DemoControls) : null)),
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
  /* WF-010: a budget decision opens the shared confirm; a rejection needs its reason. */
  const confirm = (verb: string, reason = '') => {
    const box = within(screen.getByTestId('decision-confirm'));
    if (reason) fireEvent.change(box.getByRole('textbox'), { target: { value: reason } });
    fireEvent.click(box.getByRole('button', { name: verb }));
  };
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const rowIds = (list: string) => rowsOf(list).map((r) => r.getAttribute('data-row-id') as string);
  const row = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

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

  it('shows the active scope in the header, the role note and the governed tiles', () => {
    mount('/adtech', 'CMO', { brandId: over.brandId });
    expect(screen.getByText(new RegExp(`Scope: ${brandName(over.brandId)}`))).toBeInTheDocument();
    expect(screen.getByText(ADTECH_ROLE_NOTE)).toBeInTheDocument();
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(5);
    expect(view.lines.filter((l) => l.brandId === over.brandId && l.status !== 'Draft').map((l) => l.id).sort()).toEqual(rowIds('adtech-monitor').sort());
  });

  describe('FR-7.3.01 budget set-up', () => {
    const funding = fundingOptions(channelSeed.lines, getChannelCreativeSeed().channels, over.brandId)[0];
    const campaign = db.campaigns.find((c) => c.id === over.campaignId) as (typeof db.campaigns)[number];

    const fillLine = (budget: string) => {
      click('Set up media line');
      type('Line name', 'Test line');
      pick('Brand', brandName(over.brandId));
      pick('Campaign', campaign.name);
      pick('Funding channel line', new RegExp(funding.name));
      pick('Buy type', 'Programmatic');
      type('Budget', budget);
    };

    it('rejects a new line above the approved line, shows the maximum and keeps the form', () => {
      mount('/adtech?tab=budgets');
      const before = view.lines.length;
      fillLine(String(funding.maximum + 1));
      click('Save line');
      const maximum = fmtMoney(funding.maximum, currencyOf(over.brandId));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getAllByText(new RegExp(`The approved maximum is ${maximum.replace('$', '\\$')}`)).length).toBeGreaterThanOrEqual(2);
      expect(view.lines).toHaveLength(before);
      expect(screen.getByLabelText('Line name')).toHaveValue('Test line');
      expect(screen.getByLabelText('Budget')).toHaveValue(String(funding.maximum + 1));
    });

    it("a specialist's new line waits at zero for the paid media lead", () => {
      holdEveryBrand('Campaign Manager');
      mount('/adtech?tab=budgets', 'Campaign Manager');
      const before = view.changes.length;
      fillLine('100');
      click('Save line');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const created = view.lines[0] as MediaLine;
      expect(created).toMatchObject({ name: 'Test line', budget: 0, status: 'Draft' });
      expect(view.changes).toHaveLength(before + 1);
      expect(view.changes[0]).toMatchObject({ lineId: created.id, status: 'Pending', toAmount: 100 });
    });

    it('rejects a budget change above the line and writes nothing', () => {
      mount('/adtech?tab=budgets');
      const before = view.changes.length;
      click(`Change budget on ${steady.name}`);
      type('New budget', String(funding.maximum * 10));
      type('Reason', 'More reach');
      click('Send for approval');
      expect(within(screen.getByRole('dialog')).getAllByText(/The approved maximum is/).length).toBeGreaterThan(0);
      expect(view.changes).toHaveLength(before);
      expect(view.lines.find((l) => l.id === steady.id)?.budget).toBe(steady.budget);
    });

    it('the specialist asks and the paid media lead approves', () => {
      mount('/adtech?tab=budgets', 'CMO');
      expect(within(row('adtech-budgets', pendingLine.id)).getByText(/To /)).toBeInTheDocument();
      click(`Approve change on ${pendingLine.name}`);
      confirm('Approve');
      expect(view.lines.find((l) => l.id === pendingLine.id)?.budget).toBe(pending.toAmount);
      expect(view.changes.find((c) => c.id === pending.id)).toMatchObject({ status: 'Approved', decidedOn: TODAY });
      expect(view.audit.some((e) => e.recordId === pendingLine.id && e.action === 'update')).toBe(true);
    });

    it('a Campaign Manager cannot approve', () => {
      mount('/adtech?tab=budgets', 'Campaign Manager');
      expect(screen.queryByRole('button', { name: `Approve change on ${pendingLine.name}` })).not.toBeInTheDocument();
    });

    it('a rejected change leaves the budget alone', () => {
      mount('/adtech?tab=budgets');
      click(`Reject change on ${pendingLine.name}`);
      confirm('Reject');
      expect(view.changes.find((c) => c.id === pending.id)?.status).toBe('Pending');
      confirm('Reject', 'The channel is already fully committed.');
      expect(view.lines.find((l) => l.id === pendingLine.id)?.budget).toBe(pendingLine.budget);
      expect(view.changes.find((c) => c.id === pending.id)).toMatchObject({ status: 'Rejected', decisionNote: 'The channel is already fully committed.' });
    });

    it('will not approve once the plan line has been reopened in M5.1, and shows the block', () => {
      mount('/adtech?tab=budgets');
      const approved = approvedLines(view.channelLines.records, pendingLine.brandId).filter((l) => l.channelId === pendingLine.channelId);
      act(() => {
        for (const l of approved) view.channelLines.updateIn(l.id, LINE_REOPENED);
      });
      click(`Approve change on ${pendingLine.name}`);
      confirm('Approve');
      expect(view.lines.find((l) => l.id === pendingLine.id)?.budget).toBe(pendingLine.budget);
      expect(view.changes.find((c) => c.id === pending.id)?.status).toBe('Pending');
      expect(within(row('adtech-budgets', pendingLine.id)).getByText(/no longer approved/)).toBeInTheDocument();
    });
  });

  describe('FR-7.3.02 audience sync', () => {
    const low = seed.uploads.find((u) => u.status === 'Completed' && isBelowMatchThreshold(u)) as AudienceUpload;
    const lowRow = `${low.audienceId}|${low.destinationId}`;
    const audience = customers.audiences.find((a) => a.id === low.audienceId) as CdpAudience;
    const destination = base.connectors.find((c) => c.id === low.destinationId) as Connector;
    const failed = seed.uploads.find((u) => u.status === 'Failed') as AudienceUpload;
    const failedAudience = customers.audiences.find((a) => a.id === failed.audienceId) as CdpAudience;
    const failedDestination = base.connectors.find((c) => c.id === failed.destinationId) as Connector;

    it('shows the match rate and warns below the threshold', () => {
      mount('/adtech?tab=audiences');
      const target = within(row('adtech-uploads', lowRow));
      expect(target.getByText(`${low.matchRatePct?.toFixed(1)}%`)).toBeInTheDocument();
      expect(target.getByText(matchWarning(low) as string)).toBeInTheDocument();
    });

    it('does not warn above the threshold', () => {
      mount('/adtech?tab=audiences');
      const healthy = within(row('adtech-uploads', `${failed.audienceId}|${failed.destinationId}`));
      expect(healthy.queryByText(/below the/)).not.toBeInTheDocument();
    });

    it('an upload removes people without consent and logs the count under the ad-upload gate', () => {
      mount('/adtech?tab=audiences');
      const before = view.uploads.length;
      click(`Upload ${audience.name} to ${destination.name}`);
      expect(view.uploads).toHaveLength(before + 1);
      const upload = view.uploads[0] as AudienceUpload;
      expect(upload.removedForConsent).toBeGreaterThan(0);
      expect(view.enforcement).toEqual([
        expect.objectContaining({ gate: 'Ad upload', channel: 'ads', brandId: audience.brandId, checked: upload.checked, removed: upload.removedForConsent }),
      ]);
    });

    it('a failed attempt shows the last success and retries', () => {
      mount('/adtech?tab=audiences');
      const target = within(row('adtech-uploads', `${failed.audienceId}|${failed.destinationId}`));
      expect(target.getByText(/Last success/)).toBeInTheDocument();
      expect(target.getByText(failed.failureReason as string)).toBeInTheDocument();
      click(`Retry ${failedAudience.name} to ${failedDestination.name}`);
      expect(view.uploads[0]).toMatchObject({ status: 'Completed', attempt: 2, retryOf: failed.id });
    });

    it('a platform that is down sends nothing, and the gate still logs', () => {
      mount('/adtech?tab=audiences');
      act(() => view.connectors.updateIn(destination.id, { status: 'Failed', lastError: 'Platform down' }));
      click(`Upload ${audience.name} to ${destination.name}`);
      expect(view.uploads[0]).toMatchObject({ status: 'Failed', uploaded: 0, failureReason: 'Platform down' });
      expect(view.enforcement).toHaveLength(1);
    });

    it('a draft audience names what it needs instead of offering an upload', () => {
      mount('/adtech?tab=audiences');
      const draft = customers.audiences.find((a) => a.status === 'Draft') as CdpAudience;
      const target = rowsOf('adtech-uploads').find((r) => r.getAttribute('data-row-id')?.startsWith(draft.id)) as HTMLElement;
      expect(within(target).getByText('Activate the audience first.')).toBeInTheDocument();
      expect(within(target).queryByRole('button')).not.toBeInTheDocument();
    });

    it('builds an audience from a persona into the shared M2.2 collection', () => {
      const ctx = contextFor('default');
      const large = db.brands
        .flatMap((b) => personaOptions(b.id, db.customerPersonas, ctx).map((o) => ({ ...o, brandId: b.id })))
        .find((o) => o.members >= 10);
      if (!large) throw new Error('No persona above the minimum');
      mount('/adtech?tab=audiences');
      const before = view.audiences.length;
      click('Build from persona');
      pick('Brand', brandName(large.brandId));
      pick('Persona', new RegExp(large.name));
      click('Build audience');
      expect(view.audiences).toHaveLength(before + 1);
      expect(view.audiences[0]?.rule).toEqual(personaRule(large.personaId));
      expect(rowsOf('adtech-uploads').some((r) => r.getAttribute('data-row-id')?.startsWith(view.audiences[0]?.id as string))).toBe(true);
    });

    it('refuses a persona below the minimum and keeps the dialog open', () => {
      const ctx = contextFor('default');
      const small = db.brands
        .flatMap((b) => personaOptions(b.id, db.customerPersonas, ctx).map((o) => ({ ...o, brandId: b.id })))
        .find((o) => o.members < 10);
      if (!small) throw new Error('No persona below the minimum');
      mount('/adtech?tab=audiences');
      const before = view.audiences.length;
      click('Build from persona');
      pick('Brand', brandName(small.brandId));
      pick('Persona', new RegExp(small.name));
      click('Build audience');
      expect(within(screen.getByRole('dialog')).getAllByText(/^Blocked:/).length).toBeGreaterThan(0);
      expect(view.audiences).toHaveLength(before);
    });
  });

  describe('FR-7.3.03 bid and frequency controls', () => {
    const covered = ruleForLine(over, programs, seed.bidRules) as ResolvedRule;

    it('opens in a side panel and blocks a bid above the guardrail', () => {
      mount('/adtech?tab=bids');
      click(`Open controls for ${over.name}`);
      const panel = within(screen.getByRole('dialog'));
      expect(panel.getByText(`Guardrails from ${covered.program.name}`)).toBeInTheDocument();
      type('Bid ceiling (CPM)', String(covered.rule.maxBid + 1));
      click('Save controls');
      expect(panel.getAllByText(/Blocked: the bid is above/).length).toBeGreaterThan(0);
      expect(view.lines.find((l) => l.id === over.id)?.bidAmount).toBe(over.bidAmount);
      expect(screen.getByLabelText('Bid ceiling (CPM)')).toHaveValue(String(covered.rule.maxBid + 1));
    });

    it('saves a bid on the guardrail, with the daily and frequency caps', () => {
      mount('/adtech?tab=bids');
      click(`Open controls for ${over.name}`);
      type('Bid ceiling (CPM)', String(covered.rule.maxBid));
      type('Daily cap', String(covered.rule.maxDailyCap));
      type('Frequency cap, impressions per person a week', String(covered.rule.maxFrequency));
      click('Save controls');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view.lines.find((l) => l.id === over.id)).toMatchObject({
        bidAmount: covered.rule.maxBid, dailyCap: covered.rule.maxDailyCap, frequencyCap: covered.rule.maxFrequency,
      });
    });

    it('with no open program there is nothing to save against', () => {
      mount('/adtech?tab=bids');
      click(`Open controls for ${noRules.name}`);
      expect(within(screen.getByRole('dialog')).getByText(/bid changes are blocked/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save controls' })).toBeDisabled();
    });

    it('the paid media lead keeps the rules, and a tighter rule binds at once', () => {
      mount('/adtech?tab=bids');
      click(`Edit rules for ${covered.program.name}`);
      type('Maximum bid (CPM)', '1');
      click('Save rules');
      expect(view.rules.find((r) => r.programId === covered.program.id)?.maxBid).toBe(1);
      click(`Open controls for ${over.name}`);
      click('Save controls');
      expect(within(screen.getByRole('dialog')).getAllByText(/Blocked: the bid is above/).length).toBeGreaterThan(0);
    });

    it('nobody else can edit the rules', () => {
      mount('/adtech?tab=bids', 'Campaign Manager');
      expect(screen.queryByRole('button', { name: `Edit rules for ${covered.program.name}` })).not.toBeInTheDocument();
    });
  });

  describe('FR-7.3.04 daily monitor', () => {
    it('highlights the lines off pace, and only those', () => {
      mount('/adtech');
      const flagged = rowsOf('adtech-monitor').filter((r) => r.querySelector('[data-off-pace]'));
      expect(flagged.map((r) => r.getAttribute('data-row-id')).sort()).toEqual([over.id, under.id].sort());
      expect(within(row('adtech-monitor', over.id)).getByText(/Over pace \+25\.0%/)).toBeInTheDocument();
      expect(within(row('adtech-monitor', under.id)).getByText(/Under pace -30\.0%/)).toBeInTheDocument();
    });

    it('pausing a line from the monitor writes an audit entry', () => {
      mount('/adtech');
      expect(view.audit.filter((e) => e.recordId === over.id)).toEqual([]);
      click(`Pause ${over.name}`);
      confirmPause();
      expect(view.lines.find((l) => l.id === over.id)?.status).toBe('Paused');
      const entries = view.audit.filter((e) => e.recordId === over.id);
      expect(entries).toHaveLength(1);
      expect(entries[0].action).toBe('update');
      expect(entries[0].label).toContain(ADTECH_COLLECTIONS.lines);
      expect(entries[0].label).toMatch(/status: "Active" → "Paused"/);
    });

    it('R08: a line an active incident freezes cannot be resumed', () => {
      mount('/adtech');
      click(`Pause ${over.name}`);
      confirmPause();
      click(`Resume ${over.name}`);
      expect(view.lines.find((l) => l.id === over.id)?.status).toBe('Paused');
    });

    it('a paused line resumes, and the audit trail shows both', () => {
      /* Report R08: an active incident on the line's brand and market freezes it; with the
         freeze lifted (or none), the line resumes. */
      liftEveryFreeze();
      mount('/adtech');
      click(`Pause ${over.name}`);
      confirmPause();
      click(`Resume ${over.name}`);
      expect(view.lines.find((l) => l.id === over.id)?.status).toBe('Active');
      expect(view.audit.filter((e) => e.recordId === over.id)).toHaveLength(2);
    });

    it('a line cannot resume once its funding has gone', () => {
      liftEveryFreeze();
      mount('/adtech');
      click(`Pause ${over.name}`);
      confirmPause();
      const approved = approvedLines(view.channelLines.records, over.brandId).filter((l) => l.channelId === over.channelId);
      act(() => {
        for (const l of approved) view.channelLines.updateIn(l.id, LINE_REOPENED);
      });
      click(`Resume ${over.name}`);
      expect(view.lines.find((l) => l.id === over.id)?.status).toBe('Paused');
    });

    it('simulating a day, from Administration > Demo controls (ADMIN-002), adds delivery past the last seeded day', () => {
      mount('/adtech', 'Platform Admin', {}, true);
      /* The only "Simulate next day" is the panel's; the monitor has none. */
      expect(screen.getAllByRole('button', { name: 'Simulate next day' })).toHaveLength(1);
      const before = view.facts.length;
      fireEvent.click(within(screen.getByRole('group', { name: 'AdTech & paid media' })).getByRole('button', { name: 'Simulate next day' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Simulate' }));
      expect(view.facts.length).toBeGreaterThan(before);
      expect(monitorDate(view.facts)).toBe(TODAY);
    });

    it('exports what the list shows, for the active scope', () => {
      mount('/adtech', 'CMO', { brandId: over.brandId });
      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows).toHaveLength(rowsOf('adtech-monitor').length);
      expect(rows.map((r) => r.Line)).toContain(over.name);
    });
  });

  describe('FR-7.3.05 conversion return', () => {
    const viewThrough = seed.conversions.find((c) => c.kind === 'View-through') as ConversionRecord;

    it('labels a conversion with no matching click as view-through', () => {
      mount('/adtech?tab=conversions');
      expect(within(row('adtech-conversions', viewThrough.id)).getByText('View-through')).toBeInTheDocument();
    });

    it('counts both kinds on the page', () => {
      mount('/adtech?tab=conversions');
      const summary = conversionSummary(seed.conversions);
      expect(screen.getByText(`${summary.clickThrough} click-through, ${summary.viewThrough} view-through`)).toBeInTheDocument();
    });

    it('a simulated return with no click lands as view-through, in the collection M8.1 reads', () => {
      /* ADMIN-002: the control sits in Administration > Demo controls. */
      mount('/adtech?tab=conversions', 'CMO', {}, 'adtech');
      const before = view.conversions.length;
      click('Simulate a conversion');
      click('Return conversion');
      expect(view.conversions).toHaveLength(before + 1);
      expect(view.conversions[0]).toMatchObject({ kind: 'View-through', clickId: '', source: TRACKING_SOURCE });
    });

    it('a simulated return carrying a real click lands as click-through', () => {
      mount('/adtech?tab=conversions', 'CMO', {}, 'adtech');
      click('Simulate a conversion');
      const lineId = seed.clicks[seed.clicks.length - 1].lineId;
      pick('Line', seed.lines.find((l) => l.id === lineId)?.name as string);
      pick('Click carried by the event', new RegExp(seed.clicks[seed.clicks.length - 1].id));
      click('Return conversion');
      expect(view.conversions[0]?.kind).toBe('Click-through');
    });
  });

  describe('access', () => {
    const agency = agencyScopeForRole(db, AGENCY_BUYER_ROLE);
    const assigned = seed.lines.filter((l) => agency?.campaignIds.has(l.campaignId));
    const outside = seed.lines.find((l) => !agency?.campaignIds.has(l.campaignId)) as MediaLine;

    it('an agency user sees assigned campaigns only, on every tab it has', () => {
      mount('/adtech', 'Agency User');
      expect(rowIds('adtech-monitor').sort()).toEqual(assigned.filter((l) => l.status !== 'Draft').map((l) => l.id).sort());
      expect(screen.getByText(/Assigned campaigns only/)).toBeInTheDocument();
    });

    it('an agency user has no budget, audience, feed or invoice tab, even by URL', () => {
      mount('/adtech?tab=audiences', 'Agency User');
      for (const name of [/Budget set-up/, /Audience sync/, /Product feeds/, /Invoices/]) {
        expect(screen.queryByRole('tab', { name })).not.toBeInTheDocument();
      }
      expect(screen.getByRole('tab', { name: /Daily monitor/, selected: true })).toBeInTheDocument();
    });

    it("an agency user cannot open another agency's line by URL", () => {
      mount(`/adtech?tab=bids&line=${outside.id}`, 'Agency User');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    /* ADT-009: the default pack's Agency User works for Bright North Creative, a creative agency,
       so it reads delivery and pauses nothing; a media agency keeps the controls (rule test in p1-adtech). */
    it('a creative agency user sees its assigned lines view only', () => {
      const line = assigned.find((l) => l.status === 'Active') as MediaLine;
      mount('/adtech', 'Agency User');
      expect(screen.queryByRole('button', { name: `Pause ${line.name}` })).not.toBeInTheDocument();
      expect(screen.getAllByText('View only').length).toBeGreaterThan(0);
    });

    it('SC-04: a Campaign Manager sees only assigned brands, in figures as well as rows', () => {
      const me = db.stakeholders.find((s) => s.role === 'Campaign Manager');
      const held = seed.lines.filter((l) => me?.brandIds.includes(l.brandId) && l.status !== 'Draft');
      mount('/adtech', 'Campaign Manager');
      expect(rowIds('adtech-monitor').sort()).toEqual(held.map((l) => l.id).sort());
    });

    it('SC-04: a Campaign Manager gets no other brand in audiences or the set-up form', () => {
      const me = db.stakeholders.find((s) => s.role === 'Campaign Manager');
      mount('/adtech?tab=audiences', 'Campaign Manager');
      const shown = rowIds('adtech-uploads').map((id) => id.split('|')[0]);
      const brands = shown.map((id) => customers.audiences.find((a) => a.id === id)?.brandId);
      expect(brands.every((id) => me?.brandIds.includes(id as string))).toBe(true);
    });

    it('finance reviews invoices and changes nothing else', () => {
      const invoice = seed.invoices.find((i) => i.status === 'Awaiting review') as MediaInvoice;
      mount('/adtech?tab=invoices', 'Executive');
      click(`Mark ${invoice.id} reviewed`);
      expect(view.invoices.find((i) => i.id === invoice.id)).toMatchObject({ status: 'Reviewed', reviewedOn: TODAY });
    });

    it('finance has no pause button and no simulate control', () => {
      mount('/adtech', 'Executive');
      expect(screen.queryByRole('button', { name: `Pause ${over.name}` })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Simulate next day' })).not.toBeInTheDocument();
    });

    it('only finance gets the invoice review buttons', () => {
      const invoice = seed.invoices.find((i) => i.status === 'Awaiting review') as MediaInvoice;
      mount('/adtech?tab=invoices', 'CMO');
      expect(screen.queryByRole('button', { name: `Mark ${invoice.id} reviewed` })).not.toBeInTheDocument();
    });

    it('flags the bill above tolerance on the page', () => {
      const bill = seed.invoices.find((i) => invoiceCheck(i, seed.dailyFacts).aboveTolerance) as MediaInvoice;
      mount('/adtech?tab=invoices', 'Executive');
      expect(within(row('adtech-invoices', bill.id)).getByText('Above tolerance')).toBeInTheDocument();
    });

    it('lists a feed per product in scope', () => {
      mount('/adtech?tab=feeds', 'CMO');
      expect(rowIds('adtech-feeds').sort()).toEqual(seed.feeds.map((f) => f.id).sort());
    });
  });
});
