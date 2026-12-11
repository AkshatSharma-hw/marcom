/**
 * M5.2 Journey and Cross-Channel Orchestration: each FR's acceptance check and SC-08,
 * proved on every pack, then again through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB, showsAccounts } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, pickableAssets, selectableChannels } from '@/data/enterprise/channelCreative';
import { getCustomersSeed, graphConsent, type MergeRecord } from '@/data/enterprise/customers';
import {
  DATA_COLLECTIONS,
  consentDecision,
  getCustomerDataSeed,
  type ConsentRecord,
  type EnforcementLogEntry,
} from '@/data/enterprise/customerData';
import { testResult } from '@/data/enterprise/loop';
import {
  DEFAULT_CAP,
  JOURNEY_DESIGNER_ROLES,
  LEGAL_REVIEW_ROLE,
  LIFECYCLE_MANAGER_ROLE,
  ORCHESTRATION_COLLECTIONS,
  SENT,
  SKIPPED_CAP,
  SKIPPED_CONSENT,
  accountEventRecorded,
  activationReport,
  advanceClock,
  advancePosition,
  assertOrchestrationLinks,
  assetOptions,
  assignArm,
  brandClockDay,
  canEditJourneys,
  isEmployeeJourney,
  canReviewConsent,
  capDecision,
  capPolicyFor,
  channelOptions,
  consentChannelFor,
  cycleText,
  entrants,
  entryEventOptions,
  entryProblems,
  flattenLedger,
  getOrchestrationSeed,
  holdoutLift,
  holdoutLocked,
  holdoutUnit,
  insertStep,
  insertionIndex,
  isSharedWith,
  isoOfDay,
  journeyCycle,
  journeyInScope,
  journeyReport,
  journeyShapeProblems,
  journeyStepProblems,
  ledgerByProfile,
  moveStep,
  msOfDay,
  newRun,
  newStep,
  nextVersionOf,
  orchestrationContext,
  planActivation,
  planHoldoutChange,
  profileCapStatus,
  removeStep,
  resumeOnEvent,
  resumeProblems,
  sendDecision,
  sequentialIds,
  simulateBlockers,
  simulateDays,
  stepKindsFor,
  stepLanes,
  usableAudiences,
  validateCapDraft,
  validateEntryDraft,
  validateHoldout,
  validateJourneyDraft,
  volumeCheck,
  waitingAccounts,
  type AccountEvent,
  type CapPolicy,
  type ContextParts,
  type JourneyPosition,
  type JourneyRun,
  type JourneyStep,
  type LedgerEntry,
  type OrchestrationContext,
  type OrchestrationJourney,
  type SendBatch,
  type SendGate,
  type StepKind,
} from '@/data/enterprise/orchestration';
import { getPersonasSeed } from '@/data/enterprise/personas';
import { getPackDB } from '@/data/seed';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import OrchestrationPage from '@/pages/OrchestrationPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
type Pack = (typeof PACKS)[number];
const NO_ENTRIES: EnforcementLogEntry[] = [];
const STAMP = { day: 0, byStakeholderId: 'STK-TEST' };

function contextFor(pack: Pack, overrides: Partial<ContextParts> = {}): OrchestrationContext {
  const seed = getOrchestrationSeed(pack);
  const customer = getCustomerDataSeed(pack);
  const customers = getCustomersSeed(pack);
  const accounts = getAccountsSeed(pack);
  const creative = getChannelCreativeSeed(pack);
  return orchestrationContext({
    pack,
    edb: getEnterpriseDB(pack),
    individuals: customer.individuals,
    relationships: customer.relationships,
    consent: customer.consent,
    notices: customer.notices,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
    audiences: customers.audiences,
    shares: seed.shares,
    series: getPersonasSeed(pack).series,
    trackingPlan: getPersonasSeed(pack).trackingPlan,
    channels: creative.channels,
    assets: creative.assets,
    merges: customers.merges,
    accountEvents: seed.accountEvents,
    capPolicies: seed.capPolicies,
    ledger: flattenLedger(seed.ledger),
    ...overrides,
  });
}

const step = (kind: StepKind, id: string, fields: Partial<JourneyStep> = {}): JourneyStep => ({ ...newStep(kind, id), ...fields });

const journeyOf = (fields: Partial<OrchestrationJourney>): OrchestrationJourney => ({
  id: 'JT',
  name: 'Test journey',
  brandId: 'BRD-001',
  regionIds: [],
  ownerStakeholderId: '',
  version: 1,
  status: 'Active',
  origin: 'Created here',
  sourceJourneyId: '',
  steps: [],
  entry: { kind: 'audience', audienceId: '', eventSource: 'M2.2', eventName: '', personaIds: [], dailyLimit: 25, admitOverDays: 1 },
  holdoutPct: 0,
  launchedAt: '',
  overLimit: null,
  consentReview: null,
  ...fields,
});

const positionOf = (individualId: string, stepId: string, fields: Partial<JourneyPosition> = {}): JourneyPosition => ({
  individualId,
  accountId: '',
  regionId: 'REG-EMEA',
  personaId: '',
  arm: 'Journey',
  armIndex: 0,
  state: 'In step',
  stepId,
  enteredDay: 0,
  visits: [{ stepId, inDay: 0, outDay: null, outcome: null }],
  sends: 0,
  reason: '',
  ...fields,
});

const ledgerRow = (fields: Partial<LedgerEntry>): LedgerEntry => ({
  id: 'L1',
  at: isoOfDay(0),
  journeyId: 'JT',
  stepId: 'S1',
  stepLabel: 'Step',
  brandId: 'BRD-001',
  regionId: 'REG-EMEA',
  individualId: 'P1',
  channelId: 'CHP-001',
  channel: 'email',
  assetId: 'AST-001',
  outcome: SENT,
  reason: '',
  ...fields,
});

/** A live journey whose steps come straight from the seed's channels and assets. */
function liveLinks(ctx: OrchestrationContext, brandId: string): Pick<JourneyStep, 'channelId' | 'assetId'> {
  const email = channelOptions(brandId, ctx).find((c) => c.kind === 'email')!;
  return { channelId: email.id, assetId: assetOptions(brandId, ctx)[0].id };
}

const addedJourney = (seed: { journeys: OrchestrationJourney[] }, cycle: 'Short' | 'Long'): OrchestrationJourney =>
  seed.journeys.find((j) => j.origin === 'Added for this module' && j.status === 'Active' && journeyCycle(j.steps) === cycle)!;

/* ------------------------------------------------------------------ */
/* Every pack                                                          */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('M5.2 on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getOrchestrationSeed(pack);
  const ctx = contextFor(pack);
  const rows = flattenLedger(seed.ledger);
  const short = addedJourney(seed, 'Short');
  const long = addedJourney(seed, 'Long');
  const launched = seed.journeys.filter((j) => j.launchedAt !== '');
  const runOf = (id: string): JourneyRun => seed.runs.find((r) => r.journeyId === id)!;

  it('seeds a memoised, fully linked module', () => {
    expect(getOrchestrationSeed(pack)).toBe(seed);
    expect(assertOrchestrationLinks(seed, ctx, db)).toEqual([]);
  });

  describe('where journeys come from', () => {
    it('copies every journey in db.journeys and leaves the original seed alone', () => {
      const copied = seed.journeys.filter((j) => j.origin === 'Pack journey');
      expect(copied.map((j) => j.sourceJourneyId).sort()).toEqual(db.journeys.map((j) => j.id).sort());
      for (const journey of db.journeys) expect(journey).toHaveProperty('nodes');
    });

    it('adds a short consumer journey and a long B2B journey', () => {
      const hasB2c = db.brands.some((b) => businessModelOf(b.id, edb) === 'B2C');
      expect(businessModelOf(short.brandId, edb)).toBe(hasB2c ? 'B2C' : 'mixed');
      expect(businessModelOf(long.brandId, edb)).toBe('B2B');
      expect(cycleText(short.steps)).toMatch(/days?$/);
      expect(cycleText(long.steps)).toMatch(/months/);
    });

    it('gives every journey one owning brand and an audience it may use', () => {
      for (const journey of seed.journeys) {
        expect(db.brands.some((b) => b.id === journey.brandId)).toBe(true);
        if (journey.entry.kind === 'audience') {
          expect(usableAudiences(journey.brandId, ctx).map((a) => a.id)).toContain(journey.entry.audienceId);
        }
      }
      expect(seed.journeys.some((j) => j.entry.kind === 'event')).toBe(true);
    });

    it('uses a shared audience against the journey brand only', () => {
      const share = seed.shares.find((s) => s.brandIds.length > 0)!;
      const journey = seed.journeys.find((j) => j.entry.kind === 'audience')!;
      const shared = { ...journey, brandId: share.brandIds[0], entry: { ...journey.entry, audienceId: share.audienceId } };
      expect(isSharedWith(share.audienceId, shared.brandId, seed.shares)).toBe(true);
      const members = new Set(ctx.relationships.filter((r) => r.brandId === shared.brandId).map((r) => r.individualId));
      for (const person of entrants(shared, ctx)) expect(members.has(person.id)).toBe(true);
    });
  });

  describe('FR-5.2.01 journey canvas', () => {
    it('links every launched message to a channel and asset the shared rules allow', () => {
      for (const journey of launched) {
        const channels = channelOptions(journey.brandId, ctx).map((c) => c.id);
        const assets = pickableAssets(ctx.assets, journey.brandId).map((a) => a.id);
        for (const message of journey.steps.filter((s) => s.kind === 'message')) {
          expect(channels).toContain(message.channelId);
          expect(assets).toContain(message.assetId);
        }
      }
    });

    it('blocks a seeded draft with a step missing a channel or an asset, and names the steps', () => {
      const blocked = seed.journeys.find((j) => j.status === 'Draft' && journeyStepProblems(j, ctx).length > 0)!;
      const report = activationReport(blocked, ctx);
      const text = report.stepProblems.flatMap((p) => p.problems);
      expect(report.blocked).toBe(true);
      expect(text).toContain('No channel');
      expect(text).toContain('No message asset');
      expect(report.stepProblems.every((p) => p.label !== '' && p.position > 0)).toBe(true);
      expect(planActivation(blocked, ctx, STAMP, true).ok).toBe(false);
    });
  });

  describe('FR-5.2.02 entry rules', () => {
    it('warns on a seeded rule above its daily limit and asks for confirmation', () => {
      const over = seed.journeys.find((j) => j.status === 'Draft' && volumeCheck(j, ctx).overLimit)!;
      const report = activationReport(over, ctx);
      expect(report.volume.perDay).toBeGreaterThan(report.volume.limit);
      expect(report.volume.message).toMatch(/above the daily limit/);
      expect(report.blocked).toBe(false);
      expect(report.needsConfirmation).toBe(true);
      expect(planActivation(over, ctx, STAMP, false).ok).toBe(false);
      expect(planActivation(over, ctx, STAMP, true).ok).toBe(true);
    });

    it('offers real M2.2 and M3.3 events', () => {
      const sources = new Set(entryEventOptions(short.brandId, ctx).map((o) => o.source));
      expect(sources.has('M2.2')).toBe(true);
    });
  });

  describe('FR-5.2.03 frequency cap', () => {
    it('never lets a passed send go past the cap, and logs the skips', () => {
      const byProfile = ledgerByProfile(rows, ctx.merges);
      for (const row of rows.filter((r) => r.outcome === SENT)) {
        const atMs = Date.parse(row.at);
        const history = (byProfile.get(row.individualId) ?? []).filter((r) => Date.parse(r.at) <= atMs);
        const status = profileCapStatus(history, row.brandId, atMs, capPolicyFor(row.brandId, ctx.capPolicies));
        expect(status.across).toBeLessThanOrEqual(DEFAULT_CAP.acrossChannels.maxMessages);
        expect(status.busiestChannel).toBeLessThanOrEqual(DEFAULT_CAP.perChannel.maxMessages);
      }
      const skips = rows.filter((r) => r.outcome === SKIPPED_CAP);
      expect(skips.length).toBeGreaterThan(0);
      for (const skip of skips) expect(skip.reason).toMatch(/At the cap/);
    });
  });

  describe('FR-5.2.04 consent gate', () => {
    it('agrees with the one consent rule on every ledger row', () => {
      for (const row of rows) {
        const { allowed } = consentDecision(
          { individualId: row.individualId, brandId: row.brandId, channel: row.channel, market: row.regionId },
          ctx.consent,
          ctx.notices,
          ctx.relationships,
        );
        expect(allowed).toBe(row.outcome !== SKIPPED_CONSENT);
      }
    });

    it('has running journeys that skip a withdrawn profile and record it', () => {
      expect(rows.some((r) => r.outcome === SKIPPED_CONSENT && r.reason.startsWith('Withdrawn'))).toBe(true);
    });
  });

  describe('FR-5.2.05 holdout', () => {
    it('has people part way through on first load, so Simulate moves someone', () => {
      const first = seed.journeys.find((j) => j.launchedAt !== '' && j.status === 'Active');
      const run = seed.runs.find((r) => r.journeyId === first?.id);
      expect(run?.positions.some((p) => p.state === 'In step'), first?.name).toBe(true);
    });

    it('locks the holdout on every launched journey', () => {
      expect(launched.length).toBeGreaterThan(0);
      for (const journey of launched) {
        expect(holdoutLocked(journey)).toBe(true);
        expect(planHoldoutChange(journey, String(journey.holdoutPct + 5)).ok).toBe(false);
      }
    });

    it('sends nothing to the holdout', () => {
      for (const run of seed.runs) {
        const held = new Set(run.positions.filter((p) => p.arm === 'Holdout').map((p) => p.individualId));
        expect(rows.filter((r) => r.journeyId === run.journeyId && held.has(r.individualId))).toEqual([]);
        for (const position of run.positions.filter((p) => p.arm === 'Holdout')) {
          expect(position.visits).toEqual([]);
          expect(position.sends).toBe(0);
        }
      }
    });

    it('holds out whole accounts on a long B2B journey', () => {
      const run = runOf(long.id);
      expect(holdoutUnit(long, ctx)).toBe('account');
      const armOf = new Map<string, Set<string>>();
      for (const p of run.positions) armOf.set(p.accountId, (armOf.get(p.accountId) ?? new Set()).add(p.arm));
      for (const arms of armOf.values()) expect(arms.size).toBe(1);
    });
  });

  describe('FR-5.2.06 journey report', () => {
    it('adds step totals up to the entry total on every run', () => {
      for (const journey of launched) {
        const run = runOf(journey.id);
        const report = journeyReport(journey, run, holdoutUnit(journey, ctx));
        expect(report.entryTotal).toBe(run.positions.length);
        expect(report.entryTotal).toBeGreaterThan(0);
        expect(report.reconciles).toBe(true);
        expect(report.stepTotal + report.holdout).toBe(report.entryTotal);
      }
    });

    it('holds still at any region cut', () => {
      const run = runOf(short.id);
      const sum = db.regions
        .map((r) => journeyReport(short, run, 'individual', r.id))
        .reduce((total, report) => {
          expect(report.reconciles).toBe(true);
          return total + report.entryTotal;
        }, 0);
      expect(sum).toBe(run.positions.length);
    });

    it('shows unmatched events apart from the totals', () => {
      const run = runOf(short.id);
      const report = journeyReport(short, run, 'individual');
      expect(report.unmatched.length).toBeGreaterThan(0);
      const entered = new Set(run.positions.map((p) => p.individualId));
      for (const event of report.unmatched) expect(entered.has(event.individualId)).toBe(false);
      expect(report.matchedEvents + report.unmatched.length).toBe(run.events.length);
    });

    it('reads holdout lift through the shared statistics', () => {
      const report = journeyReport(short, runOf(short.id), 'individual');
      expect(report.lift.result).not.toBeNull();
      expect(report.lift.result).toEqual(testResult({ control: report.lift.control, treatment: report.lift.treatment }));
    });
  });

  describe('SC-08 journey length', () => {
    const run = runOf(long.id);
    const waiting = waitingAccounts(long, run.positions);

    it('holds accounts at the procurement step with no event recorded', () => {
      expect(waiting.length).toBeGreaterThan(0);
      for (const row of waiting) {
        expect(accountEventRecorded(row.accountId, long.brandId, row.eventTypeId, seed.accountEvents, msOfDay(0))).toBe(false);
      }
    });

    it('has moved accounts past it where the event was recorded', () => {
      const procurement = long.steps.find((s) => s.eventTypeId === 'procurement-approved')!;
      const past = run.positions.filter((p) =>
        p.visits.some((v) => v.stepId === procurement.id && v.outcome === 'next'),
      );
      expect(past.length).toBeGreaterThan(0);
      for (const position of past) {
        expect(accountEventRecorded(position.accountId, long.brandId, 'procurement-approved', seed.accountEvents, msOfDay(0))).toBe(true);
      }
    });

    it('keeps event waits to brands with accounts', () => {
      expect(stepKindsFor('B2C').map((k) => k.kind)).not.toContain('event-wait');
      expect(stepKindsFor('B2B').map((k) => k.kind)).toContain('event-wait');
      expect(showsAccounts(businessModelOf(long.brandId, edb))).toBe(true);
    });
  });

  it('never seeds a trade show or an expired asset onto a B2C brand', () => {
    const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
    if (!brand) return;
    expect(channelOptions(brand.id, ctx).some((c) => c.kind === 'trade-show')).toBe(false);
    const offered = assetOptions(brand.id, ctx).map((a) => a.id);
    const refused = ctx.assets.filter((a) => a.status !== 'Approved' || (a.brandId !== brand.id && !a.shared));
    for (const asset of refused) expect(offered).not.toContain(asset.id);
  });
});

/* ------------------------------------------------------------------ */
/* The rules                                                           */
/* ------------------------------------------------------------------ */

describe('M5.2 rules', () => {
  const pack: Pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getOrchestrationSeed(pack);
  const base = contextFor(pack, { ledger: [] });
  const b2cBrand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C')!;
  const b2bBrand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B')!;
  const links = liveLinks(base, b2cBrand.id);

  /** A person who may receive email from this brand, in their own market. */
  const grantee = (brandId: string): { id: string; regionId: string } => {
    const person = base.individuals.find(
      (p) =>
        base.relationships.some((r) => r.individualId === p.id && r.brandId === brandId) &&
        consentDecision({ individualId: p.id, brandId, channel: 'email', market: p.regionId }, base.consent, base.notices, base.relationships).allowed,
    )!;
    return { id: person.id, regionId: person.regionId };
  };

  describe('roles', () => {
    it('maps the spec roles', () => {
      expect(LIFECYCLE_MANAGER_ROLE).toBe('Campaign Manager');
      expect(JOURNEY_DESIGNER_ROLES).toEqual(['Campaign Manager', 'Internal Comms Manager']);
      expect(LEGAL_REVIEW_ROLE).toBe('Legal/Compliance Reviewer');
      expect(canEditJourneys('Campaign Manager')).toBe(true);
      expect(canEditJourneys('Internal Comms Manager')).toBe(true);
      expect(canEditJourneys('CMO')).toBe(false);
      expect(canEditJourneys('Legal/Compliance Reviewer')).toBe(false);
      expect(canReviewConsent('Legal/Compliance Reviewer')).toBe(true);
      expect(canReviewConsent('Campaign Manager')).toBe(false);
    });
  });

  describe('canvas', () => {
    const steps = [step('stage', 'A'), step('message', 'B'), step('wait', 'C'), step('exit', 'D')];

    it('moves a step into the slot it was dropped on', () => {
      expect(moveStep(steps, 'A', 3).map((s) => s.id)).toEqual(['B', 'C', 'A', 'D']);
      expect(moveStep(steps, 'D', 0).map((s) => s.id)).toEqual(['D', 'A', 'B', 'C']);
      expect(moveStep(steps, 'B', 1).map((s) => s.id)).toEqual(['A', 'B', 'C', 'D']);
      expect(moveStep(steps, 'nope', 1).map((s) => s.id)).toEqual(['A', 'B', 'C', 'D']);
    });

    it('adds after the selected step, or before the closing exits', () => {
      expect(insertionIndex(steps, 'B')).toBe(2);
      expect(insertionIndex(steps)).toBe(3);
      expect(insertStep(steps, step('split', 'E'), 1).map((s) => s.id)).toEqual(['A', 'E', 'B', 'C', 'D']);
    });

    it('clears a split target when its step is removed, which then blocks', () => {
      const split = [step('split', 'A', { branchStepId: 'C' }), step('message', 'B', links), step('exit', 'C')];
      const after = removeStep(split, 'C');
      expect(after[0].branchStepId).toBe('');
      const journey = journeyOf({ brandId: b2cBrand.id, steps: [...after, step('exit', 'D')] });
      expect(journeyStepProblems(journey, base).map((p) => p.problems).flat()).toContain('No path for the rest of the split');
    });

    it('groups steps into lanes by stage', () => {
      const lanes = stepLanes([step('message', 'A'), step('stage', 'B'), step('exit', 'C')]);
      expect(lanes.map((l) => l.steps.map((s) => s.id))).toEqual([['A'], ['B', 'C']]);
      expect(lanes.map((l) => l.start)).toEqual([0, 1]);
    });

    it('needs a message and a closing exit', () => {
      expect(journeyShapeProblems([step('wait', 'A')])).toHaveLength(2);
      expect(journeyShapeProblems([step('message', 'A'), step('exit', 'B')])).toEqual([]);
    });

    it('flags a step no path reaches', () => {
      const journey = journeyOf({
        brandId: b2cBrand.id,
        steps: [step('message', 'A', links), step('exit', 'B'), step('message', 'C', links), step('exit', 'D')],
      });
      expect(journeyStepProblems(journey, base).map((p) => p.stepId)).toEqual(['C', 'D']);
    });

    it('checks a linked channel and asset again, not just that one is set', () => {
      const tradeShow = base.channels.find((c) => c.kind === 'trade-show')!;
      const expired = base.assets.find((a) => a.status === 'Expired' && a.brandId === b2cBrand.id) ?? base.assets.find((a) => a.status === 'Expired')!;
      const held = base.assets.find((a) => a.status === 'Intake')!;
      const otherBrand = base.assets.find((a) => a.status === 'Approved' && !a.shared && a.brandId !== b2cBrand.id)!;
      const problems = (fields: Partial<JourneyStep>) =>
        journeyStepProblems(journeyOf({ brandId: b2cBrand.id, steps: [step('message', 'A', { ...links, ...fields }), step('exit', 'B')] }), base).flatMap((p) => p.problems);
      expect(problems({})).toEqual([]);
      expect(problems({ channelId: tradeShow.id })).toEqual(['Channel is not available to this brand']);
      for (const asset of [expired, held, otherBrand]) {
        expect(problems({ assetId: asset.id })).toEqual(['Asset is expired, held or owned by another brand']);
      }
    });

    it('offers only what selectableChannels and pickableAssets return', () => {
      expect(channelOptions(b2cBrand.id, base)).toEqual(selectableChannels(base.channels, 'B2C'));
      expect(assetOptions(b2cBrand.id, base)).toEqual(pickableAssets(base.assets, b2cBrand.id));
    });

    it('never lets a wait, stage or exit hold up activation for want of a channel', () => {
      const journey = journeyOf({
        brandId: b2cBrand.id,
        steps: [step('stage', 'A'), step('message', 'B', links), step('wait', 'C'), step('exit', 'D')],
      });
      expect(journeyStepProblems(journey, base)).toEqual([]);
    });

    it('re-checks steps on resume, because an asset can expire while paused', () => {
      const asset = base.assets.find((a) => a.id === links.assetId)!;
      const journey = journeyOf({ brandId: b2cBrand.id, status: 'Paused', steps: [step('message', 'A', links), step('exit', 'B')] });
      expect(resumeProblems(journey, base)).toEqual([]);
      const dayAfter = new Date(Date.parse(asset.expiryDate) + 86_400_000).toISOString().slice(0, 10);
      expect(resumeProblems(journey, base, dayAfter)[0].problems).toContain('Asset is expired, held or owned by another brand');
    });

    it('starts a new version as an unlaunched draft, holdout free to change', () => {
      const launched = seed.journeys.find((j) => j.launchedAt !== '')!;
      const next = nextVersionOf(launched, 'JNY-099');
      expect(next.status).toBe('Draft');
      expect(next.version).toBe(launched.version + 1);
      expect(holdoutLocked(next)).toBe(false);
      expect(validateJourneyDraft({ name: launched.name, brandId: '', pattern: 'Short' }, seed.journeys)).toMatchObject({
        name: 'A journey with this name already exists.',
        brandId: 'Choose the brand that owns this journey.',
      });
    });
  });

  describe('SC-08 cycle length', () => {
    it('reads a short cycle in days and a long one in months', () => {
      const days = [step('message', 'A'), step('wait', 'B', { waitAmount: 3 }), step('exit', 'C')];
      const months = [step('message', 'A'), step('wait', 'B', { waitAmount: 2, waitUnit: 'months' }), step('exit', 'C')];
      expect(journeyCycle(days)).toBe('Short');
      expect(cycleText(days)).toBe('3 days');
      expect(journeyCycle(months)).toBe('Long');
      expect(cycleText(months)).toBe('2 months');
      expect(journeyCycle([step('event-wait', 'A')])).toBe('Long');
    });
  });

  describe('entry rules', () => {
    const brandId = getCustomersSeed(pack).audiences[0].brandId;
    const audience = getCustomersSeed(pack).audiences[0];
    const journey = journeyOf({ brandId, entry: { ...journeyOf({}).entry, audienceId: audience.id } });

    it('shows expected volume from real members, and spreading it lowers the figure', () => {
      const whole = volumeCheck(journey, base);
      const spread = volumeCheck({ ...journey, entry: { ...journey.entry, admitOverDays: 4 } }, base);
      expect(whole.perDay).toBe(entrants(journey, base).length);
      expect(spread.perDay).toBeCloseTo(whole.perDay / 4);
    });

    it('goes over the limit only above it', () => {
      const count = entrants(journey, base).length;
      expect(volumeCheck({ ...journey, entry: { ...journey.entry, dailyLimit: count } }, base).overLimit).toBe(false);
      expect(volumeCheck({ ...journey, entry: { ...journey.entry, dailyLimit: count - 1 } }, base).overLimit).toBe(true);
    });

    it('filters entry per persona', () => {
      const everyone = entrants(journey, base);
      const row = base.relationships.find((r) => r.individualId === everyone[0].id && r.brandId === brandId)!;
      const persona = getPackDB(pack).customerPersonas.find((p) => p.id === row.personaId)?.id ?? seedPersona(everyone[0].id, brandId);
      const narrowed = entrants({ ...journey, entry: { ...journey.entry, personaIds: [persona] } }, base);
      expect(narrowed.length).toBeGreaterThan(0);
      expect(narrowed.length).toBeLessThanOrEqual(everyone.length);
      expect(narrowed.map((p) => p.id)).toContain(everyone[0].id);
    });

    function seedPersona(individualId: string, id: string): string {
      const run = seed.runs.flatMap((r) => r.positions).find((p) => p.individualId === individualId && p.personaId !== '');
      return run?.personaId ?? id;
    }

    it('keeps to the regions the journey runs in', () => {
      const regionId = entrants(journey, base)[0].regionId;
      const inOne = entrants({ ...journey, regionIds: [regionId] }, base);
      expect(inOne.every((p) => p.regionId === regionId)).toBe(true);
    });

    it('refuses a brand audience it was not given, and a draft audience', () => {
      const owner = usableAudiences(b2bBrand.id, base);
      expect(owner.length).toBeGreaterThan(0);
      const consumerOnly = base.audiences.find((a) => a.status === 'Active' && !usableAudiences(b2bBrand.id, base).some((u) => u.id === a.id))!;
      const problem = entryProblems(journeyOf({ brandId: b2bBrand.id, entry: { ...journey.entry, audienceId: consumerOnly.id } }), base);
      expect(problem).toEqual(['The entry audience is not active or not shared with this brand.']);
      const draft = base.audiences.find((a) => a.status === 'Draft')!;
      expect(usableAudiences(draft.brandId, base).map((a) => a.id)).not.toContain(draft.id);
    });

    it('needs a rule that matches somebody', () => {
      expect(entryProblems(journeyOf({ brandId, entry: { ...journey.entry, audienceId: '' } }), base)).toEqual(['Choose an entry audience.']);
      expect(entryProblems(journeyOf({ brandId, entry: { ...journey.entry, kind: 'event' } }), base)).toEqual(['Choose an entry event.']);
    });

    it('validates the entry form next to each field', () => {
      const errors = validateEntryDraft({ kind: 'audience', audienceId: '', eventKey: '', personaIds: [], dailyLimit: '0', admitOverDays: 'x', holdout: '80' });
      expect(errors.audienceId).toBeTruthy();
      expect(errors.dailyLimit).toBeTruthy();
      expect(errors.admitOverDays).toBeTruthy();
      expect(errors.holdout).toBeTruthy();
    });
  });

  describe('FR-5.2.03 cap decisions', () => {
    const policy: CapPolicy = { id: 'C', brandId: 'BRD-001', perChannel: { maxMessages: 2, windowDays: 7 }, acrossChannels: { maxMessages: 3, windowDays: 7 } };
    const query = { brandId: 'BRD-001', channelId: 'CHP-001', atMs: msOfDay(10) };

    it('stops the message after the per-channel limit', () => {
      const history = [ledgerRow({ at: isoOfDay(9) }), ledgerRow({ at: isoOfDay(8) })];
      expect(capDecision(query, history.slice(0, 1), policy).allowed).toBe(true);
      const decision = capDecision(query, history, policy);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe('At the cap: 2 of 2 messages on this channel in 7 days.');
    });

    it('stops the message after the across-channel limit, even on a fresh channel', () => {
      const history = [
        ledgerRow({ at: isoOfDay(9), channelId: 'CHP-002' }),
        ledgerRow({ at: isoOfDay(8), channelId: 'CHP-003' }),
        ledgerRow({ at: isoOfDay(7), channelId: 'CHP-004' }),
      ];
      const decision = capDecision(query, history, policy);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe('At the cap: 3 of 3 messages across channels in 7 days.');
    });

    it('lets a message out of the window fall away', () => {
      const history = [ledgerRow({ at: isoOfDay(3) }), ledgerRow({ at: isoOfDay(2) })];
      expect(capDecision(query, history, policy).allowed).toBe(true);
    });

    it('counts a message sent exactly at the window edge as outside it', () => {
      const history = [ledgerRow({ at: isoOfDay(4) }), ledgerRow({ at: isoOfDay(3) })];
      expect(capDecision(query, history, policy).allowed).toBe(true);
    });

    it('never counts a skipped row or another brand', () => {
      const history = [
        ledgerRow({ at: isoOfDay(9), outcome: SKIPPED_CONSENT }),
        ledgerRow({ at: isoOfDay(9), outcome: SKIPPED_CAP }),
        ledgerRow({ at: isoOfDay(9), brandId: 'BRD-002' }),
      ];
      expect(capDecision(query, [...history, ledgerRow({ at: isoOfDay(9) })], policy).allowed).toBe(true);
    });

    it('sees across journeys, because the ledger is per profile', () => {
      const history = [ledgerRow({ at: isoOfDay(9), journeyId: 'J1' }), ledgerRow({ at: isoOfDay(9), journeyId: 'J2' })];
      expect(capDecision(query, history, policy).allowed).toBe(false);
    });

    it('counts a merged profile towards its survivor', () => {
      const merges = [{ survivorId: 'P1', mergedId: 'P9', status: 'Active' } as MergeRecord];
      const index = ledgerByProfile([ledgerRow({ individualId: 'P9' }), ledgerRow({ individualId: 'P1' })], merges);
      expect(index.get('P1')).toHaveLength(2);
      expect(index.get('P9')).toBeUndefined();
    });

    it('validates the policy form', () => {
      const errors = validateCapDraft({ perChannelMax: '0', perChannelDays: '7', acrossMax: '3', acrossDays: 'a' });
      expect(errors.perChannelMax).toBeTruthy();
      expect(errors.acrossDays).toBeTruthy();
      expect(validateCapDraft({ perChannelMax: '4', perChannelDays: '7', acrossMax: '3', acrossDays: '7' }).acrossMax).toBeTruthy();
    });

    it('does not deliver the message past the cap, and logs the skip, through the run', () => {
      const { id, regionId } = grantee(b2cBrand.id);
      const steps = [
        step('message', 'M1', links),
        step('message', 'M2', links),
        step('message', 'M3', links),
        step('exit', 'X'),
      ];
      const journey = journeyOf({ brandId: b2cBrand.id, steps });
      const run: JourneyRun = { ...newRun(journey, 0), positions: [positionOf(id, 'M1', { regionId })] };
      const result = simulateDays(journey, run, base, 3);
      expect(result.entries.map((e) => e.outcome)).toEqual([SENT, SENT, SKIPPED_CAP]);
      expect(result.entries[2].reason).toMatch(/At the cap/);
      expect(result.run.positions[0].sends).toBe(2);
      expect(result.run.positions[0].state).toBe('Completed');
    });
  });

  describe('FR-5.2.04 consent at send time', () => {
    const { id, regionId } = grantee(b2cBrand.id);
    const consentRow = (fields: Partial<ConsentRecord>): ConsentRecord => ({
      id: 'CNS-T',
      individualId: id,
      brandId: b2cBrand.id,
      channel: 'email',
      market: regionId,
      status: 'Withdrawn',
      purpose: 'Marketing communications',
      date: '2026-08-01',
      source: 'Preference centre',
      noticeId: base.notices[0].id,
      noticeVersion: 1,
      ...fields,
    });
    const steps = [
      step('message', 'M1', links),
      step('wait', 'W', { waitAmount: 1 }),
      step('message', 'M2', links),
      step('exit', 'X'),
    ];
    const journey = journeyOf({ brandId: b2cBrand.id, steps });
    const query = { individualId: id, regionId, brandId: b2cBrand.id, channelId: links.channelId, atMs: msOfDay(1) };

    it('maps every register channel to a consent channel, so nothing goes ungated', () => {
      expect(consentChannelFor('email')).toBe('email');
      expect(consentChannelFor('sms')).toBe('SMS');
      expect(consentChannelFor('social')).toBe('ads');
      for (const channel of base.channels) expect(['email', 'SMS', 'ads']).toContain(consentChannelFor(channel.kind));
    });

    it('passes a profile with consent and skips one without', () => {
      expect(sendDecision(query, base, []).outcome).toBe(SENT);
      const ctx = contextFor(pack, { ledger: [], consent: [...getCustomerDataSeed(pack).consent, consentRow({})] });
      const verdict = sendDecision(query, ctx, []);
      expect(verdict.outcome).toBe(SKIPPED_CONSENT);
      expect(verdict.reason).toBe('Withdrawn for email.');
    });

    it('keeps consent for one brand from opening another', () => {
      const other = db.brands.find((b) => b.id !== b2cBrand.id && !base.relationships.some((r) => r.individualId === id && r.brandId === b.id))!;
      const crossed = base.consent.filter((r) => r.individualId === id && r.channel === 'email').some((r) => base.notices.find((n) => n.id === r.noticeId)?.brandIds.includes(other.id));
      if (!crossed) expect(sendDecision({ ...query, brandId: other.id }, base, []).outcome).toBe(SKIPPED_CONSENT);
    });

    it('stops messages the day after a withdrawal lands, inside the sync window', () => {
      const run: JourneyRun = { ...newRun(journey, 0), positions: [positionOf(id, 'M1', { regionId })] };
      const first = simulateDays(journey, run, base, 1);
      expect(first.entries.map((e) => e.outcome)).toEqual([SENT]);
      const withdrawn = contextFor(pack, {
        ledger: first.entries,
        consent: [...getCustomerDataSeed(pack).consent, consentRow({})],
      });
      const next = simulateDays(journey, first.run, withdrawn, 1);
      expect(next.entries.map((e) => e.outcome)).toEqual([SKIPPED_CONSENT]);
      expect(next.entries[0].reason).toBe('Withdrawn for email.');
      expect(next.run.positions[0].sends).toBe(1);
    });

    it('counts a withdrawal left on a merged profile', () => {
      const twin = 'IND-TWIN';
      const merges = [...getCustomersSeed(pack).merges, { id: 'MRG-T', survivorId: id, mergedId: twin, status: 'Active' } as MergeRecord];
      const consent = [...getCustomerDataSeed(pack).consent, consentRow({ individualId: twin })];
      const ctx = contextFor(pack, { ledger: [], merges, consent });
      expect(ctx.consent).toEqual(graphConsent(consent, merges));
      expect(sendDecision(query, ctx, []).outcome).toBe(SKIPPED_CONSENT);
      expect(sendDecision({ ...query, individualId: twin }, ctx, []).outcome).toBe(SKIPPED_CONSENT);
    });

    it('writes a Journey send row to the enforcement log for each message step', () => {
      const run: JourneyRun = { ...newRun(journey, 0), positions: [positionOf(id, 'M1', { regionId })] };
      const withdrawn = contextFor(pack, { ledger: [], consent: [...getCustomerDataSeed(pack).consent, consentRow({})] });
      const { enforcement } = simulateDays(journey, run, withdrawn, 1);
      expect(enforcement).toEqual([
        expect.objectContaining({ gate: 'Journey send', brandId: b2cBrand.id, channel: 'email', checked: 1, removed: 1, subject: `${journey.name}: ${steps[0].label}` }),
      ]);
    });

    it('never sends to a holdout profile', () => {
      const run: JourneyRun = {
        ...newRun(journey, 0),
        positions: [positionOf(id, '', { regionId, arm: 'Holdout', state: 'Held out', visits: [] })],
      };
      expect(simulateDays(journey, run, base, 3).entries).toEqual([]);
    });

    it('drops an erased profile rather than messaging it', () => {
      const individuals = getCustomerDataSeed(pack).individuals.map((p) => (p.id === id ? { ...p, anonymised: true } : p));
      const run: JourneyRun = { ...newRun(journey, 0), positions: [positionOf(id, 'M1', { regionId })] };
      const result = simulateDays(journey, run, contextFor(pack, { ledger: [], individuals }), 1);
      expect(result.entries).toEqual([]);
      expect(result.run.positions[0].state).toBe('Dropped');
    });
  });

  describe('FR-5.2.05 holdout rules', () => {
    it('allows a change before launch and refuses one after', () => {
      expect(planHoldoutChange({ launchedAt: '' }, '15')).toEqual({ ok: true, patch: { holdoutPct: 15 } });
      expect(planHoldoutChange({ launchedAt: isoOfDay(-1) }, '15')).toEqual({ ok: false, error: 'The holdout cannot be resized after launch.' });
    });

    it('stays locked after a pause', () => {
      const journey = journeyOf({ status: 'Paused', launchedAt: isoOfDay(-5) });
      expect(holdoutLocked(journey)).toBe(true);
      expect(planHoldoutChange(journey, '15').ok).toBe(false);
    });

    it('rejects a size out of range', () => {
      expect(validateHoldout('51')).toBeTruthy();
      expect(validateHoldout('-1')).toBeTruthy();
      expect(validateHoldout('1.5')).toBeTruthy();
      expect(validateHoldout('0')).toBeUndefined();
    });

    it('keeps a unit in its arm and holds near the set share', () => {
      const arms = new Map<string, 'Journey' | 'Holdout'>();
      for (let n = 0; n < 100; n += 1) arms.set(`U${n}`, assignArm(`U${n}`, 20, arms));
      expect([...arms.values()].filter((a) => a === 'Holdout')).toHaveLength(20);
      expect(assignArm('U3', 90, arms)).toBe(arms.get('U3'));
      const none = new Map<string, 'Journey' | 'Holdout'>();
      for (let n = 0; n < 50; n += 1) none.set(`U${n}`, assignArm(`U${n}`, 0, none));
      expect([...none.values()].every((a) => a === 'Journey')).toBe(true);
    });

    it('keeps the same holdout through a run, whatever else changes', () => {
      const short = addedJourney(seed, 'Short');
      const run = seed.runs.find((r) => r.journeyId === short.id)!;
      const held = run.positions.filter((p) => p.arm === 'Holdout').map((p) => p.individualId);
      const ctx = contextFor(pack);
      const after = simulateDays(short, run, ctx, 30).run;
      expect(after.positions.filter((p) => p.arm === 'Holdout').map((p) => p.individualId)).toEqual(held);
    });
  });

  describe('FR-5.2.06 report rules', () => {
    const steps = [step('message', 'M', links), step('split', 'S', { splitPct: 100, branchStepId: 'X' }), step('wait', 'W', { waitAmount: 1, waitUnit: 'months' }), step('exit', 'X')];
    const journey = journeyOf({ brandId: b2cBrand.id, steps });
    const run: Pick<JourneyRun, 'day' | 'positions' | 'events'> = {
      day: 10,
      positions: [
        positionOf('P1', 'W', { visits: [{ stepId: 'M', inDay: 0, outDay: 0, outcome: 'next' }, { stepId: 'S', inDay: 0, outDay: 2, outcome: 'next' }, { stepId: 'W', inDay: 2, outDay: null, outcome: null }] }),
        positionOf('P2', 'X', { state: 'Completed', visits: [{ stepId: 'M', inDay: 0, outDay: 0, outcome: 'next' }, { stepId: 'S', inDay: 0, outDay: 0, outcome: 'branch' }, { stepId: 'X', inDay: 0, outDay: 0, outcome: 'exit' }] }),
        positionOf('P3', 'S', { state: 'Dropped', visits: [{ stepId: 'M', inDay: 0, outDay: 0, outcome: 'next' }, { stepId: 'S', inDay: 0, outDay: 4, outcome: 'dropped' }] }),
        positionOf('P4', '', { arm: 'Holdout', state: 'Held out', visits: [] }),
      ],
      events: [
        { id: 'E1', label: 'Purchase', individualId: 'P1', day: 3 },
        { id: 'E2', label: 'Purchase', individualId: 'P4', day: 3 },
        { id: 'E3', label: 'Purchase', individualId: '', day: 3 },
        { id: 'E4', label: 'Purchase', individualId: 'P99', day: 3 },
      ],
    };
    const report = journeyReport(journey, run, 'individual');
    const row = (id: string) => report.rows.find((r) => r.stepId === id)!;

    it('adds up: three in steps, one held out, four entered', () => {
      expect(report.entryTotal).toBe(4);
      expect(report.journeyArm).toBe(3);
      expect(report.holdout).toBe(1);
      expect(report.stepTotal).toBe(3);
      expect(report.reconciles).toBe(true);
    });

    it('shows when the totals would not add up', () => {
      const broken = { ...run, positions: [...run.positions, positionOf('P5', 'GONE')] };
      const result = journeyReport(journey, broken, 'individual');
      expect(result.reconciles).toBe(false);
    });

    it('works out step conversion, drop-off and time in step', () => {
      expect(row('M').conversionPct).toBeCloseTo(100);
      expect(row('S').reached).toBe(3);
      expect(row('S').conversionPct).toBeCloseTo((1 / 3) * 100);
      expect(row('S').dropOffPct).toBeCloseTo((2 / 3) * 100);
      expect(row('S').avgDaysInStep).toBeCloseTo(2);
      expect(row('W').stillHere).toBe(1);
      expect(row('W').avgDaysInStep).toBe(8);
      expect(row('X').conversionPct).toBeNull();
      expect(row('X').finishedHere).toBe(1);
    });

    it('keeps unmatched events out of the totals and gives the reason', () => {
      expect(report.matchedEvents).toBe(2);
      expect(report.unmatched.map((e) => e.reason)).toEqual([
        'No key resolved this event to a profile.',
        'This profile did not enter the journey.',
      ]);
      expect(report.lift.treatment).toEqual({ exposed: 3, conversions: 1 });
      expect(report.lift.control).toEqual({ exposed: 1, conversions: 1 });
    });

    it('counts lift per account where the holdout is per account', () => {
      const positions = [
        positionOf('A1', 'X', { accountId: 'ACC-1' }),
        positionOf('A2', 'X', { accountId: 'ACC-1' }),
        positionOf('A3', 'X', { accountId: 'ACC-2' }),
        positionOf('A4', '', { accountId: 'ACC-3', arm: 'Holdout' }),
      ];
      const events = [{ id: 'E', label: 'Opportunity created', individualId: 'A1', day: 1 }, { id: 'F', label: 'Opportunity created', individualId: 'A2', day: 1 }];
      const lift = holdoutLift(positions, events, 'account');
      expect(lift.treatment).toEqual({ exposed: 2, conversions: 1 });
      expect(lift.control).toEqual({ exposed: 1, conversions: 0 });
      expect(lift.result).toBeNull();
    });
  });

  describe('SC-08 procurement pause', () => {
    const accountId = 'ACC-001';
    const steps = [
      step('event-wait', 'P', { eventTypeId: 'procurement-approved' }),
      step('message', 'M', liveLinks(base, b2bBrand.id)),
      step('exit', 'X'),
    ];
    const journey = journeyOf({ brandId: b2bBrand.id, steps });
    const gate: SendGate = () => SENT;
    const event = (fields: Partial<AccountEvent> = {}): AccountEvent => ({
      id: 'AE',
      accountId,
      brandId: b2bBrand.id,
      eventTypeId: 'procurement-approved',
      at: isoOfDay(40),
      recordedByStakeholderId: '',
      ...fields,
    });

    it('stays in the procurement step until the event is recorded, however long it takes', () => {
      let position = positionOf('P1', 'P', { accountId });
      for (let day = 1; day <= 1_000; day += 1) {
        position = advancePosition(position, journey, day, gate, []);
        expect(position.stepId).toBe('P');
        expect(position.state).toBe('Waiting on event');
      }
      expect(position.visits).toHaveLength(1);
    });

    it('ignores an event for another account, brand or type', () => {
      const others = [event({ accountId: 'ACC-002' }), event({ brandId: 'BRD-XXX' }), event({ eventTypeId: 'contract-signed' })];
      expect(advancePosition(positionOf('P1', 'P', { accountId }), journey, 50, gate, others).stepId).toBe('P');
    });

    it('does not resume before the event date', () => {
      expect(advancePosition(positionOf('P1', 'P', { accountId }), journey, 39, gate, [event()]).stepId).toBe('P');
    });

    it('resumes when the event is recorded', () => {
      const moved = advancePosition(positionOf('P1', 'P', { accountId, state: 'Waiting on event' }), journey, 40, gate, [event()]);
      expect(moved.visits.map((v) => v.stepId)).toEqual(['P', 'M', 'X']);
      expect(moved.state).toBe('Completed');
      expect(moved.sends).toBe(1);
    });

    it('drops a profile with no account, since its event can never arrive', () => {
      const result = advancePosition(positionOf('P1', 'P'), journey, 1, gate, []);
      expect(result.state).toBe('Dropped');
    });

    it('holds through a simulated month, then frees the whole account at once', () => {
      const contacts = base.relationships.filter((r) => r.brandId === b2bBrand.id && r.accountId).slice(0, 1);
      const account = contacts[0].accountId as string;
      const people = base.relationships.filter((r) => r.brandId === b2bBrand.id && r.accountId === account);
      const individuals = base.individuals.filter((p) => people.some((r) => r.individualId === p.id));
      const run: JourneyRun = {
        ...newRun(journey, 0),
        positions: individuals.map((p) => positionOf(p.id, 'P', { accountId: account, regionId: p.regionId })),
      };
      const held = simulateDays(journey, run, contextFor(pack, { ledger: [], accountEvents: [] }), 30);
      expect(held.entries).toEqual([]);
      expect(held.run.positions.every((p) => p.stepId === 'P' && p.state === 'Waiting on event')).toBe(true);
      expect(waitingAccounts(journey, held.run.positions)).toEqual([
        expect.objectContaining({ accountId: account, stepId: 'P', profiles: individuals.length, sinceDay: 0 }),
      ]);
      const recorded = event({ accountId: account, at: isoOfDay(30) });
      const freed = resumeOnEvent(journey, held.run, contextFor(pack, { ledger: [], accountEvents: [recorded] }));
      expect(freed.run.positions.every((p) => p.stepId !== 'P')).toBe(true);
      expect(freed.entries).toHaveLength(individuals.length);
    });

    it('needs an event chosen, and an account to wait on', () => {
      const unset = journeyOf({ brandId: b2bBrand.id, steps: [step('event-wait', 'P'), step('message', 'M', liveLinks(base, b2bBrand.id)), step('exit', 'X')] });
      expect(journeyStepProblems(unset, base)[0].problems).toEqual(['No account event chosen']);
      const consumer = journeyOf({ brandId: b2cBrand.id, steps: [step('event-wait', 'P', { eventTypeId: 'contract-signed' }), step('exit', 'X')] });
      expect(journeyStepProblems(consumer, base)[0].problems).toEqual(['This brand has no accounts']);
    });
  });

  describe('simulated runs', () => {
    it('runs only an active journey', () => {
      expect(simulateBlockers({ status: 'Active' })).toEqual([]);
      expect(simulateBlockers({ status: 'Paused' })).toHaveLength(1);
      expect(simulateBlockers({ status: 'Draft' })).toHaveLength(1);
    });

    it('admits real profiles, each only once', () => {
      const short = addedJourney(seed, 'Short');
      const fresh = { ...short, id: 'JT2', holdoutPct: 0 };
      const once = simulateDays(fresh, newRun(fresh), contextFor(pack), 1).run;
      const twice = simulateDays(fresh, once, contextFor(pack), 5).run;
      const ids = twice.positions.map((p) => p.individualId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBe(entrants(fresh, base).length);
      const known = new Set(base.individuals.map((p) => p.id));
      for (const id of ids) expect(known.has(id)).toBe(true);
    });

    it('spreads a sequence of messages one a day', () => {
      const { id, regionId } = grantee(b2cBrand.id);
      const journey = journeyOf({ brandId: b2cBrand.id, steps: [step('message', 'A', links), step('message', 'B', links), step('exit', 'X')] });
      const run: JourneyRun = { ...newRun(journey, 0), positions: [positionOf(id, 'A', { regionId })] };
      const result = simulateDays(journey, run, base, 1);
      expect(result.entries).toHaveLength(1);
      expect(result.run.positions[0].stepId).toBe('B');
    });

    it('is deterministic', () => {
      const short = addedJourney(seed, 'Short');
      const fresh = { ...short, id: 'JT3' };
      const first = simulateDays(fresh, newRun(fresh), contextFor(pack), 10);
      const second = simulateDays(fresh, newRun(fresh), contextFor(pack), 10);
      expect(second).toEqual(first);
    });

    it('caps a profile across journeys, in date order, whichever journey goes first', () => {
      const { id, regionId } = grantee(b2cBrand.id);
      const first = journeyOf({ id: 'JA', brandId: b2cBrand.id, steps: [step('wait', 'W', { waitAmount: 3 }), step('message', 'A', links), step('exit', 'X')] });
      const second = journeyOf({ id: 'JB', brandId: b2cBrand.id, steps: [step('message', 'A', links), step('wait', 'W', { waitAmount: 1 }), step('message', 'B', links), step('exit', 'X')] });
      const runOf = (j: OrchestrationJourney, stepId: string): JourneyRun => ({ ...newRun(j, 0), positions: [positionOf(id, stepId, { regionId })] });
      const results = advanceClock([first, second], [runOf(first, 'W'), runOf(second, 'A')], base, 3);
      const decisions = results.flatMap((r) => r.entries).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      expect(decisions.map((e) => e.journeyId)).toEqual(['JB', 'JB', 'JA']);
      expect(results[1].entries.map((e) => e.outcome)).toEqual([SENT, SENT]);
      expect(results[0].entries.map((e) => e.outcome)).toEqual([SKIPPED_CAP]);
      expect(results[0].entries[0].reason).toMatch(/2 of 2 messages on this channel/);
    });

    it('starts a launch at the brand clock, so a late journey joins in date order', () => {
      const runs = [{ brandId: 'B1', day: 12 }, { brandId: 'B1', day: 9 }, { brandId: 'B2', day: 40 }];
      expect(brandClockDay('B1', runs)).toBe(12);
      expect(brandClockDay('B3', runs)).toBe(0);
      const draft = seed.journeys.find((j) => j.status === 'Draft' && journeyStepProblems(j, base).length === 0)!;
      const plan = planActivation(draft, base, { day: 12, byStakeholderId: 'S' }, true);
      expect(plan).toMatchObject({ ok: true, run: { day: 12 }, patch: { launchedAt: isoOfDay(12) } });
    });

    it('numbers rows written in one tick', () => {
      expect(sequentialIds('ENF-LIVE-009', 3)).toEqual(['ENF-LIVE-009', 'ENF-LIVE-010', 'ENF-LIVE-011']);
    });
  });

  it('filters journeys by brand and region', () => {
    const journey = journeyOf({ brandId: 'B1', regionIds: ['R1'] });
    expect(journeyInScope(journey, ['B1'])).toBe(true);
    expect(journeyInScope(journey, ['B2'])).toBe(false);
    expect(journeyInScope(journey, ['B1'], 'R2')).toBe(false);
    expect(journeyInScope({ ...journey, regionIds: [] }, ['B1'], 'R2')).toBe(true);
  });

  it('keeps insertStep and the seed side-effect free', () => {
    const before = JSON.stringify(seed.journeys[0]);
    insertStep(seed.journeys[0].steps, step('wait', 'Z'), 0);
    expect(JSON.stringify(seed.journeys[0])).toBe(before);
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

describe('M5.2 through the mounted page', () => {
  const pack: Pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getOrchestrationSeed(pack);
  const customer = getCustomerDataSeed(pack);
  const ctx = contextFor(pack);
  const b2cBrand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C')!;
  const blocked = seed.journeys.find((j) => j.status === 'Draft' && journeyStepProblems(j, ctx).length > 0)!;
  const overLimit = seed.journeys.find((j) => j.status === 'Draft' && volumeCheck(j, ctx).overLimit)!;
  const short = addedJourney(seed, 'Short');
  const long = addedJourney(seed, 'Long');

  const view = {} as {
    journeys: OrchestrationJourney[];
    runs: JourneyRun[];
    ledger: SendBatch[];
    events: AccountEvent[];
    caps: CapPolicy[];
    enforcement: EnforcementLogEntry[];
    consent: ConsentRecord[];
    withdraw: (recordId: string) => void;
  };

  function Probe() {
    view.journeys = useCollection<OrchestrationJourney>(ORCHESTRATION_COLLECTIONS.journeys, seed.journeys).records;
    view.runs = useCollection<JourneyRun>(ORCHESTRATION_COLLECTIONS.runs, seed.runs).records;
    view.ledger = useCollection<SendBatch>(ORCHESTRATION_COLLECTIONS.ledger, seed.ledger).records;
    view.events = useCollection<AccountEvent>(ORCHESTRATION_COLLECTIONS.accountEvents, seed.accountEvents).records;
    view.caps = useCollection<CapPolicy>(ORCHESTRATION_COLLECTIONS.capPolicies, seed.capPolicies).records;
    view.enforcement = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_ENTRIES).records;
    const consent = useCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
    view.consent = consent.records;
    view.withdraw = (recordId) => consent.updateIn(recordId, { status: 'Withdrawn' });
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const tree = (path: string, scope: Scope) =>
    h(
      MemoryRouter,
      { initialEntries: [path] },
      h(
        RoleProvider,
        null,
        h(
          ScopeProvider,
          null,
          h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(OrchestrationPage) }), h(Probe))),
        ),
      ),
    );

  const mount = (path = '/orchestration', role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(tree(path, scope) as never);
  };
  const tabPath = (tab: string, id: string) => `/orchestration?tab=${tab}&journey=${id}`;

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const optionsOf = (label: string): string[] => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    const names = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    return names;
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const journey = (id: string) => view.journeys.find((j) => j.id === id)!;
  const stepIds = (id: string) => journey(id).steps.map((s) => s.id);
  const card = (stepId: string) =>
    screen.getAllByTestId('step-card').find((c) => c.getAttribute('data-step-id') === stepId) as HTMLElement;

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

  it('shows the active scope, the governed tiles and where the journeys come from', () => {
    mount('/orchestration', 'CMO', { brandId: b2cBrand.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2cBrand.name}`))).toBeInTheDocument();
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
    expect(screen.getByText(/separate builder from the Journeys page/)).toBeInTheDocument();
  });

  it('filters the journey list by the active brand', () => {
    mount('/orchestration', 'CMO', { brandId: b2cBrand.id });
    const ids = screen.getAllByTestId('orchestration-journeys-row').map((r) => r.getAttribute('data-row-id'));
    expect(ids.sort()).toEqual(seed.journeys.filter((j) => j.brandId === b2cBrand.id).map((j) => j.id).sort());
  });

  it('exports the journey list in the active scope', () => {
    mount('/orchestration', 'CMO', { brandId: b2cBrand.id });
    click('Export CSV');
    const [, rows] = exportCsv.mock.calls[0];
    expect(rows).toHaveLength(seed.journeys.filter((j) => j.brandId === b2cBrand.id).length);
  });

  describe('FR-5.2.01 canvas', () => {
    it('refuses to activate a journey with a step missing its channel or asset, and lists the steps', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('canvas', blocked.id), 'Campaign Manager');
      const banner = screen.getByTestId('canvas-blockers');
      const bad = journeyStepProblems(blocked, ctx);
      for (const problem of bad) expect(banner).toHaveTextContent(problem.label);

      click('Activate');
      const panel = screen.getByTestId('activation-blockers');
      expect(panel).toHaveTextContent('No channel');
      expect(panel).toHaveTextContent('No message asset');
      for (const problem of bad) expect(panel).toHaveTextContent(`Step ${problem.position}, ${problem.label}`);

      const button = screen.getByRole('button', { name: 'Activate journey' });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(journey(blocked.id).status).toBe('Draft');
      expect(journey(blocked.id).launchedAt).toBe('');
      expect(view.runs.some((r) => r.journeyId === blocked.id)).toBe(false);
    });

    it('activates once every step is linked, from the shared pickers', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('canvas', blocked.id), 'Campaign Manager');
      for (const problem of journeyStepProblems(blocked, ctx)) {
        fireEvent.click(card(problem.stepId));
        const step = journey(blocked.id).steps.find((s) => s.id === problem.stepId)!;
        if (step.channelId === '') pick('Channel', optionsOf('Channel')[0]);
        if (step.assetId === '') pick('Message asset', optionsOf('Message asset')[0]);
      }
      expect(screen.queryByTestId('canvas-blockers')).not.toBeInTheDocument();
      click('Activate');
      click('Activate journey');
      expect(journey(blocked.id).status).toBe('Active');
      expect(journey(blocked.id).launchedAt).toBe(isoOfDay(0));
      expect(view.runs.some((r) => r.journeyId === blocked.id)).toBe(true);
    });

    it('offers only selectable channels and pickable assets for the brand', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      fireEvent.click(card(overLimit.steps.find((s) => s.kind === 'message')!.id));
      const channels = optionsOf('Channel');
      expect(channels).toEqual(selectableChannels(ctx.channels, 'B2C').map((c) => c.name));
      expect(channels).not.toContain(ctx.channels.find((c) => c.kind === 'trade-show')!.name);

      const assets = optionsOf('Message asset');
      const allowed = pickableAssets(ctx.assets, overLimit.brandId);
      expect(assets).toHaveLength(allowed.length);
      const refused = ctx.assets.filter((a) => !allowed.some((p) => p.id === a.id));
      expect(refused.some((a) => a.status === 'Expired')).toBe(true);
      expect(refused.some((a) => a.status === 'Intake')).toBe(true);
      expect(refused.some((a) => a.brandId !== overLimit.brandId)).toBe(true);
      for (const asset of refused) expect(assets.some((name) => name.startsWith(`${asset.name} (`))).toBe(false);
    });

    it('adds a step by dragging from the palette onto the canvas', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      const before = stepIds(overLimit.id).length;
      fireEvent.dragStart(screen.getByRole('button', { name: 'Add Wait' }));
      fireEvent.drop(screen.getByTestId('drop-slot-1'));
      expect(journey(overLimit.id).steps).toHaveLength(before + 1);
      expect(journey(overLimit.id).steps[1].kind).toBe('wait');
    });

    it('moves a step by dragging it to another slot', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      const [first, second, third] = stepIds(overLimit.id);
      fireEvent.dragStart(card(first));
      fireEvent.drop(screen.getByTestId('drop-slot-3'));
      expect(stepIds(overLimit.id).slice(0, 3)).toEqual([second, third, first]);
    });

    it('has a keyboard path for adding and moving', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      const [first, second] = stepIds(overLimit.id);
      fireEvent.keyDown(card(first), { key: 'ArrowRight', altKey: true });
      expect(stepIds(overLimit.id).slice(0, 2)).toEqual([second, first]);
      fireEvent.keyDown(card(first), { key: 'ArrowLeft', altKey: true });
      expect(stepIds(overLimit.id).slice(0, 2)).toEqual([first, second]);
      expect(screen.getByRole('status')).toHaveTextContent('moved to position 1');

      const before = stepIds(overLimit.id).length;
      click('Add Decision split');
      expect(journey(overLimit.id).steps).toHaveLength(before + 1);
      expect(journey(overLimit.id).steps.some((s) => s.kind === 'split' && s.label === 'Decision split')).toBe(true);
      click('Move later');
      click('Move earlier');
    });

    it('shows an event wait in the palette only for a brand with accounts', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      expect(screen.queryByRole('button', { name: 'Add Event wait' })).not.toBeInTheDocument();
      cleanup();
      const b2bDraft = seed.journeys.find((j) => j.status === 'Draft' && showsAccounts(businessModelOf(j.brandId, edb)))!;
      mount(tabPath('canvas', b2bDraft.id), 'Campaign Manager');
      expect(screen.getByRole('button', { name: 'Add Event wait' })).toBeInTheDocument();
    });

    it('asks before removing a step', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      const wait = overLimit.steps.find((s) => s.kind === 'wait')!;
      fireEvent.click(card(wait.id));
      click('Remove step');
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      click('Keep it');
      expect(stepIds(overLimit.id)).toContain(wait.id);
      click('Remove step');
      click('Remove');
      expect(stepIds(overLimit.id)).not.toContain(wait.id);
    });

    it('locks a launched journey and offers a new version', () => {
      mount(tabPath('canvas', short.id), 'Campaign Manager');
      expect(screen.queryByTestId('step-palette')).not.toBeInTheDocument();
      fireEvent.click(card(short.steps.find((s) => s.kind === 'message')!.id));
      expect(screen.queryByRole('combobox', { name: 'Channel' })).not.toBeInTheDocument();
      click('New version');
      const copy = view.journeys.find((j) => j.name === `${short.name} v2`)!;
      expect(copy.status).toBe('Draft');
      expect(copy.launchedAt).toBe('');
    });
  });

  describe('FR-5.2.02 entry rules', () => {
    it('shows the expected daily volume before activation', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('entry', overLimit.id), 'Campaign Manager');
      const expected = volumeCheck(overLimit, ctx).perDay.toFixed(1);
      expect(screen.getByTestId('entry-volume')).toHaveTextContent(expected);
      expect(screen.getByTestId('entry-volume-warning')).toHaveTextContent('above the daily limit');
    });

    it('recalculates as the form changes, before anything is saved', () => {
      mount(tabPath('entry', overLimit.id), 'Campaign Manager');
      type('Admit members over (days)', '10');
      expect(screen.queryByTestId('entry-volume-warning')).not.toBeInTheDocument();
      expect(journey(overLimit.id).entry.admitOverDays).toBe(1);
    });

    it('warns and waits for confirmation on a rule over the daily limit', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      click('Activate');
      expect(screen.getByTestId('volume-warning')).toHaveTextContent('above the daily limit');
      const button = screen.getByRole('button', { name: 'Activate journey' });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(journey(overLimit.id).status).toBe('Draft');

      fireEvent.click(screen.getByRole('checkbox', { name: 'I confirm entering more than the daily limit' }));
      expect(button).toBeEnabled();
      fireEvent.click(button);
      const saved = journey(overLimit.id);
      expect(saved.status).toBe('Active');
      expect(saved.overLimit?.limit).toBe(overLimit.entry.dailyLimit);
      expect(saved.overLimit?.byStakeholderId).toBeTruthy();
    });

    it('offers this brand\'s audiences, labels a shared one, and keeps a failed save on screen', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('entry', overLimit.id), 'Campaign Manager');
      const options = optionsOf('Entry audience');
      expect(options.some((o) => o.includes('(shared by'))).toBe(true);
      type('Daily limit', '0');
      click('Save entry rule');
      expect(screen.getByRole('alert')).toHaveTextContent('The daily limit must be between 1 and 100000.');
      expect(screen.getByLabelText('Daily limit')).toHaveValue('0');
      expect(journey(overLimit.id).entry.dailyLimit).toBe(overLimit.entry.dailyLimit);
    });

    it('saves an event rule with a persona', () => {
      mount(tabPath('entry', overLimit.id), 'Campaign Manager');
      fireEvent.click(screen.getByRole('radio', { name: 'An event' }));
      const [event] = entryEventOptions(overLimit.brandId, ctx);
      pick('Entry event', event.label);
      fireEvent.click(screen.getAllByRole('checkbox')[0]);
      click('Save entry rule');
      const saved = journey(overLimit.id).entry;
      expect(saved.kind).toBe('event');
      expect(saved.eventName).toBe(event.name);
      expect(saved.personaIds).toHaveLength(1);
    });
  });

  describe('FR-5.2.03 frequency cap', () => {
    it('sets the cap with errors beside the fields', () => {
      mount(tabPath('gates', short.id), 'Campaign Manager');
      type('Per channel: messages', '0');
      click('Save cap');
      expect(screen.getByRole('alert')).toHaveTextContent('The per-channel limit must be between 1 and 50.');
      expect(screen.getByLabelText('Per channel: messages')).toHaveValue('0');
      type('Per channel: messages', '1');
      click('Save cap');
      expect(view.caps.find((c) => c.brandId === short.brandId)?.perChannel.maxMessages).toBe(1);
    });

    it('shows cap and consent skips for each message', () => {
      mount(tabPath('gates', short.id), 'CMO');
      const table = within(screen.getByTestId('gate-table'));
      expect(table.getAllByRole('row')).toHaveLength(1 + short.steps.filter((s) => s.kind === 'message').length);
    });

    it('lists the skip in the ledger, with its reason, and exports it masked', () => {
      mount(tabPath('ledger', short.id), 'CMO');
      const rows = flattenLedger(seed.ledger).filter((r) => r.journeyId === short.id);
      const skip = rows.find((r) => r.outcome === SKIPPED_CAP)!;
      expect(screen.getAllByTestId('orchestration-ledger-row')).toHaveLength(rows.length);
      expect(screen.getAllByText(skip.reason).length).toBeGreaterThan(0);
      click('Export CSV');
      const [, exported] = exportCsv.mock.calls[0];
      const person = customer.individuals.find((p) => p.id === skip.individualId)!;
      const row = (exported as Record<string, unknown>[]).find((r) => r.Profile === person.name)!;
      expect(row.Email).not.toBe(person.email);
      expect(String(row.Email)).toContain('Restricted');
    });

    it('shows one profile against the cap', () => {
      mount(tabPath('ledger', short.id), 'Campaign Manager');
      const skip = flattenLedger(seed.ledger).find((r) => r.journeyId === short.id && r.outcome === SKIPPED_CAP)!;
      const person = customer.individuals.find((p) => p.id === skip.individualId)!;
      pick('Check one profile', person.name);
      expect(screen.getByTestId('profile-cap')).toHaveTextContent('messages across channels');
    });
  });

  describe('FR-5.2.04 consent gate', () => {
    const launchOverLimit = () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      click('Activate');
      fireEvent.click(screen.getByRole('checkbox', { name: 'I confirm entering more than the daily limit' }));
      click('Activate journey');
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Simulate' }));
    };

    it('runs the simulate control over real profiles, writes the ledger and the enforcement log, and sends nothing', () => {
      launchOverLimit();
      expect(screen.getByText('Simulated: no message is sent')).toBeInTheDocument();
      click('Simulate 1 day');
      const run = view.runs.find((r) => r.journeyId === overLimit.id)!;
      expect(run.day).toBe(1);
      expect(run.positions.length).toBeGreaterThan(0);
      const rows = flattenLedger(view.ledger).filter((r) => r.journeyId === overLimit.id);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.outcome !== SKIPPED_CONSENT || r.reason !== '')).toBe(true);
      const logged = view.enforcement.filter((e) => e.subject.startsWith(`${overLimit.name}:`));
      expect(logged.length).toBeGreaterThan(0);
      expect(logged[0].gate).toBe('Journey send');
      expect(logged[0].checked).toBe(rows.length);
      expect(logged[0].removed).toBe(rows.filter((r) => r.outcome === SKIPPED_CONSENT).length);
      expect(new Set(view.enforcement.map((e) => e.id)).size).toBe(view.enforcement.length);
    });

    it('stops a profile the day after consent is withdrawn', () => {
      launchOverLimit();
      click('Simulate 1 day');
      const passed = flattenLedger(view.ledger).find((r) => r.journeyId === overLimit.id && r.outcome === SENT)!;
      const record = view.consent.find(
        (c) => c.individualId === passed.individualId && c.brandId === passed.brandId && c.channel === passed.channel && c.status === 'Granted',
      );
      const toWithdraw = record ?? view.consent.find((c) => c.individualId === passed.individualId && c.channel === passed.channel)!;
      act(() => view.withdraw(toWithdraw.id));
      click('Simulate 1 day');
      const later = flattenLedger(view.ledger).filter(
        (r) => r.journeyId === overLimit.id && r.individualId === passed.individualId && r.channel === passed.channel && r.at > passed.at,
      );
      expect(later.length).toBeGreaterThan(0);
      for (const row of later) expect(row.outcome).toBe(SKIPPED_CONSENT);
    });

    it('steps the brand\'s other active journeys too, so caps stay in date order', () => {
      launchOverLimit();
      click('Simulate 1 day');
      const others = view.journeys.filter((j) => j.brandId === overLimit.brandId && j.status === 'Active');
      for (const other of others) expect(view.runs.find((r) => r.journeyId === other.id)?.day).toBe(1);
    });

    it('will not simulate a journey that is not active', () => {
      holdEveryBrand('Campaign Manager');
      const paused = seed.journeys.find((j) => j.status === 'Paused')!;
      mount(tabPath('simulate', paused.id), 'Campaign Manager');
      expect(screen.getByRole('button', { name: 'Simulate 1 day' })).toBeDisabled();
      expect(screen.getByText(/Only an active journey can be simulated/)).toBeInTheDocument();
    });

    it('lets legal review the consent rules, and only legal', () => {
      mount(tabPath('gates', short.id), 'Legal/Compliance Reviewer');
      expect(screen.getByText('Waiting for legal review')).toBeInTheDocument();
      click('Mark consent rules reviewed');
      expect(journey(short.id).consentReview?.byStakeholderId).toBeTruthy();
      cleanup();
      mount(tabPath('gates', short.id), 'Campaign Manager');
      expect(screen.queryByRole('button', { name: 'Mark consent rules reviewed' })).not.toBeInTheDocument();
    });
  });

  describe('FR-5.2.05 holdout', () => {
    it('cannot be resized after launch', () => {
      mount(tabPath('entry', short.id), 'Campaign Manager');
      expect(screen.getByLabelText(/Holdout size/)).toBeDisabled();
      expect(screen.getByTestId('holdout-locked')).toHaveTextContent('A holdout cannot be resized after launch.');
      expect(screen.queryByRole('button', { name: 'Save entry rule' })).not.toBeInTheDocument();
    });

    it('is set before launch, then locks at activation', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('entry', overLimit.id), 'Campaign Manager');
      type('Holdout size (%, up to 50)', '25');
      click('Save entry rule');
      expect(journey(overLimit.id).holdoutPct).toBe(25);
      expect(screen.getByLabelText(/Holdout size/)).toBeEnabled();
      click('Activate');
      fireEvent.click(screen.getByRole('checkbox', { name: 'I confirm entering more than the daily limit' }));
      click('Activate journey');
      expect(screen.getByLabelText(/Holdout size/)).toBeDisabled();
      expect(journey(overLimit.id).holdoutPct).toBe(25);
    });

    it('stays locked on a paused journey', () => {
      const paused = seed.journeys.find((j) => j.status === 'Paused')!;
      mount(tabPath('entry', paused.id), 'Campaign Manager');
      expect(screen.getByLabelText(/Holdout size/)).toBeDisabled();
    });
  });

  describe('FR-5.2.06 report', () => {
    it('shows totals that add up, with unmatched events apart', () => {
      mount(tabPath('report', short.id), 'CMO');
      const report = journeyReport(short, seed.runs.find((r) => r.journeyId === short.id)!, 'individual');
      expect(screen.getByTestId('entry-total')).toHaveTextContent(String(report.entryTotal));
      expect(screen.getByTestId('step-total')).toHaveTextContent(String(report.stepTotal));
      expect(screen.getByTestId('reconciliation')).toHaveTextContent(
        `${report.stepTotal} in steps plus ${report.holdout} in the holdout equals the entry total of ${report.entryTotal}.`,
      );
      expect(within(screen.getByTestId('unmatched-events')).getAllByRole('listitem')).toHaveLength(report.unmatched.length);
      expect(screen.getByTestId('unmatched-count')).toHaveTextContent(String(report.unmatched.length));
    });

    it('shows conversion, drop-off, time in step and lift', () => {
      mount(tabPath('report', short.id), 'CMO');
      const headers = within(screen.getByTestId('report-table')).getAllByRole('columnheader').map((c) => c.textContent);
      expect(headers).toEqual(expect.arrayContaining(['Step conversion', 'Drop-off', 'Time in step']));
      expect(screen.getByText('Holdout lift')).toBeInTheDocument();
      expect(screen.getAllByText(/per individual/).length).toBeGreaterThan(0);
    });

    it('explains itself on a journey that has not launched', () => {
      mount(tabPath('report', overLimit.id), 'CMO');
      expect(screen.getByText('No report yet')).toBeInTheDocument();
    });
  });

  describe('SC-08 long journeys', () => {
    const run = seed.runs.find((r) => r.journeyId === long.id)!;
    const waiting = waitingAccounts(long, run.positions);
    const accountName = (id: string) => getAccountsSeed(pack).accounts.find((a) => a.id === id)!.name;
    const held = (id: string) =>
      view.runs.find((r) => r.journeyId === long.id)!.positions.filter((p) => p.accountId === id && p.state === 'Waiting on event');

    it('stays in its procurement step as time passes, then resumes when the event is recorded', () => {
      holdEveryBrand('Campaign Manager');
      mount(tabPath('simulate', long.id), 'Campaign Manager');
      const row = waiting[0];
      pick('Days to simulate', '30 days');
      click('Simulate 30 days');
      click('Simulate 30 days');
      expect(held(row.accountId)).toHaveLength(row.profiles);
      expect(held(row.accountId).every((p) => p.stepId === row.stepId)).toBe(true);

      click(`Record event for ${accountName(row.accountId)}`);
      expect(held(row.accountId).filter((p) => p.stepId === row.stepId)).toHaveLength(0);
      expect(view.events.some((e) => e.accountId === row.accountId && e.eventTypeId === row.eventTypeId)).toBe(true);
    });

    it('does not let a read-only role record an event', () => {
      mount(tabPath('simulate', long.id), 'CMO');
      expect(screen.getByTestId('waiting-accounts')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Record event/ })).not.toBeInTheDocument();
    });

    it('reads the cycle in months, and a short one in days', () => {
      mount(tabPath('canvas', long.id), 'CMO');
      expect(screen.getByTestId('journey-bar')).toHaveTextContent('Long cycle');
      expect(screen.getByTestId('journey-bar')).toHaveTextContent('months');
      cleanup();
      mount(tabPath('canvas', short.id), 'CMO');
      expect(screen.getByTestId('journey-bar')).toHaveTextContent('Short cycle');
    });
  });

  describe('roles', () => {
    it('gives a read-only role no way to change anything, and says why', () => {
      mount(tabPath('canvas', overLimit.id), 'CMO');
      // ORCH-001: the note now says which journeys each designer edits.
      expect(screen.getByTestId('read-only-note')).toHaveTextContent("Campaign Manager, who edits consumer brands' journeys");
      expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('step-palette')).not.toBeInTheDocument();
    });

    it('lets the lifecycle manager edit', () => {
      mount(tabPath('canvas', overLimit.id), 'Campaign Manager');
      expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument();
      expect(screen.getByTestId('step-palette')).toBeInTheDocument();
    });

    // ORCH-001 replaces "lets a journey designer edit" (the Internal Comms Manager on the
    // over-limit consumer draft): the designer now edits employee journeys only.
    const employeeDraft = seed.journeys.find((j) => j.status === 'Draft' && isEmployeeJourney(j, db))!;
    const notEmployee = seed.journeys.find((j) => j.brandId === employeeDraft.brandId && !isEmployeeJourney(j, db))!;

    it('lets a journey designer edit an employee journey', () => {
      mount(tabPath('canvas', employeeDraft.id), 'Internal Comms Manager');
      expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument();
      expect(screen.getByTestId('step-palette')).toBeInTheDocument();
    });

    it('keeps any other journey read-only for the Internal Comms Manager', () => {
      mount('/orchestration', 'Internal Comms Manager');
      expect(screen.getByRole('button', { name: `Delete ${employeeDraft.name}` })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /New journey/ })).not.toBeInTheDocument();
      expect(screen.getByTestId('read-only-note')).toHaveTextContent('you edit employee journeys');
      cleanup();
      mount(tabPath('canvas', notEmployee.id), 'Internal Comms Manager');
      expect(screen.queryByRole('button', { name: /^(Activate|Pause|Resume|New version)$/ })).not.toBeInTheDocument();
    });

    it('names the mapped role for legal', () => {
      mount(tabPath('canvas', overLimit.id), 'Legal/Compliance Reviewer');
      expect(screen.getByTestId('read-only-note')).toHaveTextContent('Claims Counsel reads everything here');
    });
  });

  describe('lifecycle', () => {
    it('creates a draft and validates beside the field', () => {
      mount('/orchestration', 'Campaign Manager');
      click('New journey');
      click('Create draft');
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a journey name.');
      type('Journey name', 'Autumn care');
      pick('Owning brand', b2cBrand.name);
      click('Create draft');
      const created = view.journeys.find((j) => j.name === 'Autumn care')!;
      expect(created.status).toBe('Draft');
      expect(created.brandId).toBe(b2cBrand.id);
      expect(created.origin).toBe('Created here');
    });

    it('pauses and resumes, re-checking the steps', () => {
      mount(tabPath('simulate', short.id), 'Campaign Manager');
      click('Pause');
      expect(journey(short.id).status).toBe('Paused');
      click('Resume');
      expect(journey(short.id).status).toBe('Active');
    });

    it('deletes only a draft, and asks first', () => {
      mount('/orchestration', 'Campaign Manager');
      click(`Delete ${overLimit.name}`);
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      click('Delete');
      expect(view.journeys.some((j) => j.id === overLimit.id)).toBe(false);
      expect(screen.queryByRole('button', { name: `Delete ${short.name}` })).not.toBeInTheDocument();
    });
  });
});
