/**
 * M7.2 Lifecycle and Marketing Automation: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import {
  AUTOMATION_COLLECTIONS,
  DEFAULT_SLA_HOURS,
  HOUR_MS,
  MIN_SEGMENT_RECORDS,
  MQL_SCORE_THRESHOLD,
  SALES_MANAGER_ROLE,
  SALES_OWNER_ROLE,
  VELOCITY_DIMENSIONS,
  assertAutomationLinks,
  automationTiles,
  canChangeStage,
  canConfigureRouting,
  canEditTriggers,
  canLogResponse,
  canSetSla,
  contactView,
  emptyRuleDraft,
  emptyTriggerDraft,
  fmtShare,
  getAutomationSeed,
  inRoutingWindow,
  isBackwardMove,
  leadInScope,
  matchTriggerPeople,
  personIntervals,
  planStageMove,
  previewTrigger,
  routeLead,
  ruleConflicts,
  ruleMatches,
  runBlockers,
  salesforceResponsePatch,
  segmentOf,
  simulateTriggerRun,
  simulatedNowMs,
  slaAlertId,
  slaAlertsDue,
  slaRows,
  slaStatus,
  stageHistoryOf,
  stageTargets,
  territoryOverlap,
  triggerFamiliesFor,
  triggerTypeOf,
  triggerTypesFor,
  validateRuleDraft,
  validateSlaHours,
  validateStageMove,
  validateTriggerDraft,
  velocityBySegment,
  wouldHaveRouted,
  type Lead,
  type RoutingRule,
  type SimulatedClock,
  type StageChange,
  type Trigger,
  type TriggerContext,
  type TriggerRun,
} from '@/data/enterprise/automation';
import {
  DATA_COLLECTIONS,
  LIFECYCLE_STAGES,
  consentDecision,
  filterByConsent,
  getCustomerDataSeed,
  maskEmail,
  maskPhone,
  type ConsentRecord,
  type Connector,
  type EnforcementLogEntry,
  type Individual,
} from '@/data/enterprise/customerData';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { AutomationControls } from '@/components/admin/DemoControls';
import AutomationPage from '@/pages/AutomationPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const NO_ENTRIES: EnforcementLogEntry[] = [];

const contextFor = (pack: (typeof PACKS)[number]): TriggerContext => {
  const customer = getCustomerDataSeed(pack);
  return { ...customer, leads: getAutomationSeed(pack).leads, pack };
};

const rule = (fields: Partial<RoutingRule>): RoutingRule => ({
  id: 'R1',
  name: 'Rule',
  brandId: 'B1',
  productId: '',
  territories: ['Germany'],
  accountId: '',
  minScore: 60,
  maxScore: 100,
  priority: 1,
  ownerStakeholderId: 'S1',
  enabled: true,
  ...fields,
});

const change = (fields: Partial<StageChange>): StageChange => ({
  id: 'C1',
  individualId: 'P1',
  from: null,
  to: 'Lead',
  at: '2026-01-01T00:00:00.000Z',
  reasonCode: '',
  actorStakeholderId: '',
  origin: 'Seeded history',
  ...fields,
});

/* ------------------------------------------------------------------ */
/* Every pack                                                          */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('M7.2 on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const customer = getCustomerDataSeed(pack);
  const { accounts } = getAccountsSeed(pack);
  const seed = getAutomationSeed(pack);
  const ctx = contextFor(pack);
  const rows = slaRows(seed.leads, customer.individuals, seed.slaPolicies, DEMO_NOW_MS);
  const byState = (state: string) => rows.filter((r) => r.status.state === state);

  it('seeds a memoised, fully linked module', () => {
    expect(getAutomationSeed(pack)).toBe(seed);
    expect(assertAutomationLinks(seed, customer, db)).toEqual([]);
  });

  describe('FR-7.2.01 trigger library', () => {
    it('seeds triggers per brand and persona, each with a live event source', () => {
      expect(seed.triggers.length).toBeGreaterThan(0);
      for (const trigger of seed.triggers) {
        expect(trigger.brandId).not.toBe('');
        expect(trigger.personaId).not.toBe('');
        expect(customer.connectors.some((c) => c.id === trigger.eventSource)).toBe(true);
        expect(validateTriggerDraft(trigger, businessModelOf(trigger.brandId, edb), customer.connectors)).toEqual({});
      }
    });

    it('covers sign-up, trial start, inactivity and purchase somewhere in the library', () => {
      const types = new Set(seed.triggers.map((t) => t.typeId));
      for (const id of ['trial-start', 'inactivity', 'purchase']) expect(types).toContain(id);
      expect(triggerTypeOf('sign-up')).toBeDefined();
    });

    it('rejects a trigger with no event source, however the rest is filled in', () => {
      const [first] = seed.triggers;
      const model = businessModelOf(first.brandId, edb);
      for (const eventSource of ['', '   ']) {
        const errors = validateTriggerDraft({ ...first, eventSource }, model, customer.connectors);
        expect(errors.eventSource).toMatch(/cannot be saved/);
      }
      const missing = validateTriggerDraft({ ...first, eventSource: 'CON-NOPE' }, model, customer.connectors);
      expect(missing.eventSource).toBeDefined();
    });

    it('gives a brand only the trigger families of its business model', () => {
      for (const trigger of seed.triggers) {
        const model = businessModelOf(trigger.brandId, edb);
        const family = triggerTypeOf(trigger.typeId)?.family;
        expect(triggerFamiliesFor(model)).toContain(family);
        if (family === 'MQL routing') expect(showsAccounts(model)).toBe(true);
        else expect(showsHouseholds(model)).toBe(true);
      }
    });

    it('counts the matching people the consent rule lets through and skips', () => {
      for (const trigger of seed.triggers) {
        const people = matchTriggerPeople(trigger, ctx);
        const preview = previewTrigger(trigger, ctx);
        const expected = filterByConsent(people, trigger.brandId, trigger.channel, ctx.consent, ctx.notices, ctx.relationships);
        expect(people.length).toBeGreaterThan(0);
        expect(preview.matched).toBe(people.length);
        expect(preview.receive).toBe(expected.allowed.length);
        expect(preview.skipped).toBe(expected.removed.length);
        expect(preview.receive + preview.skipped).toBe(preview.matched);
        expect(preview.reasons.reduce((sum, r) => sum + r.count, 0)).toBe(preview.skipped);
      }
    });

    it('seeds at least one trigger that skips someone and one that reaches someone', () => {
      const previews = seed.triggers.map((t) => previewTrigger(t, ctx));
      expect(previews.some((p) => p.skipped > 0)).toBe(true);
      expect(previews.some((p) => p.receive > 0)).toBe(true);
    });

    it('never lets through anyone consentDecision refuses', () => {
      const trigger = seed.triggers.find((t) => previewTrigger(t, ctx).skipped > 0) as Trigger;
      const people = matchTriggerPeople(trigger, ctx);
      const allowed = people.filter(
        (p) =>
          consentDecision(
            { individualId: p.id, brandId: trigger.brandId, channel: trigger.channel, market: p.regionId },
            ctx.consent,
            ctx.notices,
            ctx.relationships,
          ).allowed,
      );
      expect(previewTrigger(trigger, ctx).receive).toBe(allowed.length);
    });

    it('writes an enforcement entry with the Lifecycle message gate on a simulated run', () => {
      const [trigger] = seed.triggers;
      const preview = previewTrigger(trigger, ctx);
      const { enforcement, run } = simulateTriggerRun(trigger, ctx, DEMO_NOW_ISO);
      expect(enforcement).toEqual({
        gate: 'Lifecycle message',
        at: DEMO_NOW_ISO,
        brandId: trigger.brandId,
        channel: trigger.channel,
        subject: trigger.name,
        checked: preview.matched,
        removed: preview.skipped,
      });
      expect(run).toMatchObject({ triggerId: trigger.id, matched: preview.matched, received: preview.receive, skipped: preview.skipped });
    });

    it('drops an erased person from the match', () => {
      const trigger = seed.triggers.find((t) => matchTriggerPeople(t, ctx).length > 0) as Trigger;
      const [person] = matchTriggerPeople(trigger, ctx);
      const individuals = ctx.individuals.map((p) => (p.id === person.id ? { ...p, anonymised: true } : p));
      expect(matchTriggerPeople(trigger, { ...ctx, individuals }).some((p) => p.id === person.id)).toBe(false);
    });

    it('narrows the count to the region in scope', () => {
      const trigger = [...seed.triggers].sort((a, b) => matchTriggerPeople(b, ctx).length - matchTriggerPeople(a, ctx).length)[0];
      const total = db.regions.reduce((sum, r) => sum + previewTrigger(trigger, ctx, r.id).matched, 0);
      expect(total).toBe(previewTrigger(trigger, ctx).matched);
    });

    it('shows a failed and a delayed feed on a seeded trigger', () => {
      const statuses = new Set(seed.triggers.map((t) => customer.connectors.find((c) => c.id === t.eventSource)?.status));
      expect(statuses).toContain('Failed');
      expect(statuses).toContain('Delayed');
    });
  });

  describe('FR-7.2.02 lead routing', () => {
    it('seeds one lead per account contact, with territory, account and score', () => {
      const contacts = customer.relationships.filter((r) => r.kind === 'account-contact');
      expect(seed.leads).toHaveLength(contacts.length);
      for (const lead of seed.leads) {
        const relationship = contacts.find((r) => r.id === lead.relationshipId);
        expect(relationship?.individualId).toBe(lead.individualId);
        expect(relationship?.accountId).toBe(lead.accountId);
        expect(accounts.some((a) => a.id === lead.accountId)).toBe(true);
        expect(lead.territory).not.toBe('');
        expect(lead.score).toBeGreaterThanOrEqual(0);
        expect(lead.score).toBeLessThanOrEqual(100);
      }
    });

    it('seeds exactly one territory overlap, and it has leads in common', () => {
      const conflicts = ruleConflicts(seed.rules, seed.leads, DEMO_NOW_MS);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].territories.length).toBeGreaterThan(0);
      expect(conflicts[0].sharedLeads).toBeGreaterThan(0);
    });

    it('counts only leads from the last 30 days on each rule', () => {
      const old = seed.leads.filter((l) => l.mqlAt && !inRoutingWindow(l, DEMO_NOW_MS));
      expect(old.length).toBeGreaterThan(0);
      for (const r of seed.rules) {
        const expected = seed.leads.filter(
          (l) => l.mqlAt && Date.parse(l.mqlAt) > DEMO_NOW_MS - 30 * 86_400_000 && ruleMatches(r, l),
        );
        expect(wouldHaveRouted(r, seed.leads, DEMO_NOW_MS)).toBe(expected.length);
      }
      expect(seed.rules.some((r) => wouldHaveRouted(r, seed.leads, DEMO_NOW_MS) > 0)).toBe(true);
    });

    it('routes every seeded MQL and later stage, and no lead that never qualified', () => {
      for (const lead of seed.leads) {
        expect(Boolean(lead.routedAt)).toBe(Boolean(lead.mqlAt));
        if (lead.routedAt) expect(lead.ownerStakeholderId).not.toBe('');
      }
    });
  });

  describe('FR-7.2.03 SLA tracking', () => {
    it('seeds one breached MQL, one inside its target and the rest answered', () => {
      expect(byState('Breached')).toHaveLength(1);
      expect(byState('Inside target')).toHaveLength(1);
      expect(byState('Answered').length).toBeGreaterThanOrEqual(1);
      expect(rows).toHaveLength(customer.individuals.filter((p) => p.lifecycleStage === 'MQL').length);
    });

    it('puts the three demo timers on one brand, so one scope shows them', () => {
      const [breached] = byState('Breached');
      const [inside] = byState('Inside target');
      expect(inside.lead.brandId).toBe(breached.lead.brandId);
      expect(byState('Answered').some((r) => r.lead.brandId === breached.lead.brandId)).toBe(true);
    });

    it('raises the owner and the manager once each, then nothing', () => {
      const manager = db.stakeholders.find((s) => s.role === SALES_MANAGER_ROLE)?.id as string;
      const owner = db.stakeholders.find((s) => s.role === SALES_OWNER_ROLE)?.id as string;
      const due = slaAlertsDue(rows, [], manager);
      expect(due.map((n) => n.recipientStakeholderId).sort()).toEqual([manager, owner].sort());
      expect(due.every((n) => n.notifKind === 'sla-breach' && n.subjectId === byState('Breached')[0].id)).toBe(true);
      expect(slaAlertsDue(rows, due, manager)).toEqual([]);
    });

    it('stops the timer on a Salesforce response', () => {
      const [row] = byState('Breached');
      const answered = { ...row.lead, ...salesforceResponsePatch(DEMO_NOW_ISO) };
      const later = slaStatus(answered, row.targetHours, DEMO_NOW_MS + 500 * HOUR_MS);
      const now = slaStatus(answered, row.targetHours, DEMO_NOW_MS);
      expect(later.running).toBe(false);
      expect(later.state).toBe('Answered late');
      expect(later.elapsedMs).toBe(now.elapsedMs);
      expect(answered.responseSource).toMatch(/simulated/i);
    });

    it('breaches the inside lead once enough simulated time passes', () => {
      const [row] = byState('Inside target');
      const after = slaStatus(row.lead, row.targetHours, DEMO_NOW_MS + (row.targetHours + 1) * HOUR_MS);
      expect(after.state).toBe('Breached');
    });
  });

  describe('FR-7.2.04 lifecycle stages', () => {
    it('logs a history that ends on each person’s current stage', () => {
      for (const person of customer.individuals) {
        const history = stageHistoryOf(person.id, seed.stageLog);
        expect(history.length).toBeGreaterThan(0);
        expect(history.at(-1)?.to).toBe(person.lifecycleStage);
        expect(history[0].from).toBeNull();
      }
    });

    it('keeps seeded history in order and before the demo clock', () => {
      for (const person of customer.individuals) {
        const times = stageHistoryOf(person.id, seed.stageLog).map((r) => Date.parse(r.at));
        expect([...times].sort((a, b) => a - b)).toEqual(times);
        expect(Math.max(...times)).toBeLessThanOrEqual(DEMO_NOW_MS);
      }
    });

    it('uses only the shared stage names', () => {
      for (const row of seed.stageLog) expect(LIFECYCLE_STAGES).toContain(row.to);
    });
  });

  describe('FR-7.2.05 velocity', () => {
    const report = velocityBySegment(seed.leads, seed.stageLog, (lead) =>
      segmentOf(lead, VELOCITY_DIMENSIONS[0].id, accounts, db.regions),
    );

    it('seeds a segment below the minimum, which shows no averages', () => {
      const below = report.filter((r) => r.belowMinimum);
      expect(below.length).toBeGreaterThanOrEqual(1);
      for (const row of below) {
        expect(row.records).toBeLessThan(MIN_SEGMENT_RECORDS);
        expect(Object.values(row.averages).every((value) => value === null)).toBe(true);
      }
    });

    it('computes averages for the others from stage history', () => {
      const row = report.find((r) => !r.belowMinimum && r.averages.entryToMql !== null);
      expect(row).toBeDefined();
      const members = seed.leads.filter((l) => l.source === row?.segment);
      const days = members.flatMap((lead) => {
        const value = personIntervals(stageHistoryOf(lead.individualId, seed.stageLog)).entryToMql;
        return value === undefined ? [] : [value];
      });
      expect(row?.averages.entryToMql).toBeCloseTo(days.reduce((a, b) => a + b, 0) / days.length, 6);
    });

    it('sees a new stage move as soon as it is logged', () => {
      const [row] = report.filter((r) => r.belowMinimum);
      const members = seed.leads.filter((l) => l.source === row.segment);
      const fresh = seed.leads.filter((l) => l.source !== row.segment).slice(0, MIN_SEGMENT_RECORDS);
      const moved = velocityBySegment([...members, ...fresh], seed.stageLog, () => row.segment);
      expect(moved[0].records).toBeGreaterThan(row.records);
    });
  });
});

/* ------------------------------------------------------------------ */
/* Rules on hand-built records                                         */
/* ------------------------------------------------------------------ */

describe('M7.2 rules', () => {
  const lead = (fields: Partial<Lead>): Lead => ({
    id: 'L1',
    individualId: 'P1',
    relationshipId: 'REL1',
    accountId: 'A1',
    brandId: 'B1',
    businessUnitId: 'U1',
    regionId: 'REG-EMEA',
    productId: '',
    territory: 'Germany',
    score: 70,
    source: 'Web form',
    mqlAt: null,
    routedAt: null,
    respondedAt: null,
    responseSource: '',
    ruleId: '',
    ownerStakeholderId: '',
    ...fields,
  });

  describe('trigger types by model', () => {
    it('gives a B2C brand no MQL routing and a B2B brand no win-back', () => {
      expect(triggerFamiliesFor('B2C')).toEqual(['Lifecycle', 'Subscription', 'Win-back']);
      expect(triggerFamiliesFor('B2B')).toEqual(['MQL routing']);
      expect(triggerFamiliesFor('mixed')).toEqual(['Lifecycle', 'Subscription', 'Win-back', 'MQL routing']);
    });

    it('refuses a type that does not apply to the brand', () => {
      const draft = { ...emptyTriggerDraft('B1'), name: 'x', personaId: 'P', message: 'm', typeId: 'mql-reached', eventSource: 'C' };
      const connectors = [{ id: 'C', enabled: true, feedsCdp: true }] as Connector[];
      expect(validateTriggerDraft(draft, 'B2C', connectors).typeId).toMatch(/does not apply/);
      expect(validateTriggerDraft(draft, 'B2B', connectors)).toEqual({});
      expect(triggerTypesFor('B2C').some((t) => t.id === 'mql-reached')).toBe(false);
    });

    it('refuses a switched-off connector as an event source', () => {
      const draft = { ...emptyTriggerDraft('B1'), eventSource: 'C' };
      const connectors = [{ id: 'C', enabled: false, feedsCdp: true }] as Connector[];
      expect(validateTriggerDraft(draft, 'B2C', connectors).eventSource).toBeDefined();
    });

    it('blocks a run that could not fire, and says why', () => {
      const trigger = { status: 'Paused', eventSource: 'C' } as Trigger;
      const failed = [{ id: 'C', name: 'Feed', status: 'Failed', enabled: true }] as Connector[];
      const healthy = [{ id: 'C', name: 'Feed', status: 'Healthy', enabled: true }] as Connector[];
      expect(runBlockers(trigger, failed)).toHaveLength(2);
      expect(runBlockers({ ...trigger, status: 'Active' }, healthy)).toEqual([]);
      expect(runBlockers({ ...trigger, status: 'Active' }, [])).toHaveLength(1);
    });
  });

  describe('consent follows the live records', () => {
    it('moves a person to skipped the moment they withdraw', () => {
      const ctx = contextFor('default');
      const { triggers } = getAutomationSeed('default');
      const trigger = triggers.find((t) => previewTrigger(t, ctx).receive > 0) as Trigger;
      const before = previewTrigger(trigger, ctx);
      const person = matchTriggerPeople(trigger, ctx).find(
        (p) =>
          consentDecision(
            { individualId: p.id, brandId: trigger.brandId, channel: trigger.channel, market: p.regionId },
            ctx.consent,
            ctx.notices,
            ctx.relationships,
          ).allowed,
      ) as Individual;
      const withdrawal: ConsentRecord = {
        id: 'CNS-TEST',
        individualId: person.id,
        brandId: trigger.brandId,
        channel: trigger.channel,
        market: person.regionId,
        status: 'Withdrawn',
        purpose: 'Marketing',
        date: '2026-08-01',
        source: 'Preference centre',
        noticeId: ctx.notices[0].id,
        noticeVersion: 1,
      };
      const after = previewTrigger(trigger, { ...ctx, consent: [withdrawal, ...ctx.consent] });
      expect(after.receive).toBe(before.receive - 1);
      expect(after.skipped).toBe(before.skipped + 1);
      expect(after.reasons.some((r) => r.reason.startsWith('Withdrawn'))).toBe(true);
    });
  });

  describe('routing', () => {
    it('matches on territory, account, score, brand and product', () => {
      const target = lead({ productId: 'P1' });
      expect(ruleMatches(rule({}), target)).toBe(true);
      expect(ruleMatches(rule({ territories: ['France'] }), target)).toBe(false);
      expect(ruleMatches(rule({ territories: [], accountId: 'A1' }), target)).toBe(true);
      expect(ruleMatches(rule({ accountId: 'A2' }), target)).toBe(false);
      expect(ruleMatches(rule({ minScore: 71 }), target)).toBe(false);
      expect(ruleMatches(rule({ maxScore: 69 }), target)).toBe(false);
      expect(ruleMatches(rule({ brandId: 'B2' }), target)).toBe(false);
      expect(ruleMatches(rule({ productId: 'P2' }), target)).toBe(false);
    });

    it('takes the lowest priority number and skips a disabled rule', () => {
      const first = rule({ id: 'A', priority: 2 });
      const second = rule({ id: 'B', priority: 1 });
      expect(routeLead(lead({}), [first, second])?.id).toBe('B');
      expect(routeLead(lead({}), [first, { ...second, enabled: false }])?.id).toBe('A');
      expect(routeLead(lead({}), [{ ...first, enabled: false }])).toBeUndefined();
    });

    it('flags two rules that share a territory and a score band', () => {
      const a = rule({ id: 'A', territories: ['Germany', 'Austria'] });
      const b = rule({ id: 'B', territories: ['Austria', 'France'], minScore: 80, priority: 2 });
      expect(territoryOverlap(a, b)).toEqual({ territories: ['Austria'], scoreFrom: 80, scoreTo: 100 });
      const [conflict] = ruleConflicts([b, a], [], DEMO_NOW_MS);
      expect(conflict.ruleIds).toEqual(['A', 'B']);
    });

    it('does not flag rules no single lead could match both of', () => {
      const a = rule({ id: 'A', maxScore: 79 });
      expect(territoryOverlap(a, rule({ id: 'B', minScore: 80 }))).toBeNull();
      expect(territoryOverlap(a, rule({ id: 'B', brandId: 'B2' }))).toBeNull();
      expect(territoryOverlap(a, rule({ id: 'B', territories: ['France'] }))).toBeNull();
      expect(territoryOverlap(a, rule({ id: 'B', enabled: false }))).toBeNull();
      expect(territoryOverlap(rule({ id: 'A', accountId: 'X' }), rule({ id: 'B', accountId: 'Y' }))).toBeNull();
      expect(territoryOverlap(rule({ id: 'A', productId: 'X' }), rule({ id: 'B', productId: 'Y' }))).toBeNull();
      expect(territoryOverlap(a, rule({ id: 'B', territories: [] }))).toBeNull();
    });

    it('holds the 30 day window at both ends', () => {
      const day = 86_400_000;
      expect(inRoutingWindow({ mqlAt: new Date(DEMO_NOW_MS - 29 * day).toISOString() }, DEMO_NOW_MS)).toBe(true);
      expect(inRoutingWindow({ mqlAt: new Date(DEMO_NOW_MS - 30 * day).toISOString() }, DEMO_NOW_MS)).toBe(false);
      expect(inRoutingWindow({ mqlAt: new Date(DEMO_NOW_MS + day).toISOString() }, DEMO_NOW_MS)).toBe(false);
      expect(inRoutingWindow({ mqlAt: null }, DEMO_NOW_MS)).toBe(false);
    });

    it('validates a rule draft', () => {
      const blank = validateRuleDraft(emptyRuleDraft());
      expect(blank.name).toBeDefined();
      expect(blank.brandId).toBeDefined();
      expect(blank.territories).toBeDefined();
      const ok = { ...emptyRuleDraft('B1'), name: 'Rule', territories: ['Germany'] };
      expect(validateRuleDraft(ok)).toEqual({});
      expect(validateRuleDraft({ ...ok, minScore: '90', maxScore: '80' }).maxScore).toBeDefined();
      expect(validateRuleDraft({ ...ok, minScore: '101' }).minScore).toBeDefined();
      expect(validateRuleDraft({ ...ok, priority: '0' }).priority).toBeDefined();
    });
  });

  describe('SLA', () => {
    const routedAt = new Date(DEMO_NOW_MS - 10 * HOUR_MS).toISOString();

    it('breaches only past the target, not at it', () => {
      expect(slaStatus({ routedAt, respondedAt: null }, 10, DEMO_NOW_MS).state).toBe('Inside target');
      expect(slaStatus({ routedAt, respondedAt: null }, 10, DEMO_NOW_MS + 1).state).toBe('Breached');
    });

    it('has no timer until the lead is routed', () => {
      expect(slaStatus({ routedAt: null, respondedAt: null }, 10, DEMO_NOW_MS)).toMatchObject({ state: 'Not routed', running: false });
    });

    it('gives a re-routed lead a fresh alert id', () => {
      const first = slaAlertId({ id: 'L1', routedAt }, 'owner');
      const second = slaAlertId({ id: 'L1', routedAt: DEMO_NOW_ISO }, 'owner');
      expect(first).not.toBe(second);
      expect(first).not.toBe(slaAlertId({ id: 'L1', routedAt }, 'manager'));
    });

    it('skips an erased person and anyone no longer an MQL', () => {
      const person = { id: 'P1', name: 'A', lifecycleStage: 'MQL' } as Individual;
      const target = lead({ routedAt });
      expect(slaRows([target], [person], [], DEMO_NOW_MS)).toHaveLength(1);
      expect(slaRows([target], [{ ...person, anonymised: true }], [], DEMO_NOW_MS)).toHaveLength(0);
      expect(slaRows([target], [{ ...person, lifecycleStage: 'SQL' }], [], DEMO_NOW_MS)).toHaveLength(0);
      expect(slaRows([target], [person], [], DEMO_NOW_MS)[0].targetHours).toBe(DEFAULT_SLA_HOURS);
    });

    it('raises no alert to a blank recipient', () => {
      const person = { id: 'P1', name: 'A', lifecycleStage: 'MQL' } as Individual;
      const late = new Date(DEMO_NOW_MS - 100 * HOUR_MS).toISOString();
      const breached = slaRows([lead({ routedAt: late, ownerStakeholderId: '' })], [person], [], DEMO_NOW_MS);
      expect(slaAlertsDue(breached, [], 'MGR').map((n) => n.recipientStakeholderId)).toEqual(['MGR']);
    });

    it('validates the target', () => {
      expect(validateSlaHours('24')).toBeUndefined();
      for (const bad of ['', '0', '-1', 'abc', '169']) expect(validateSlaHours(bad)).toBeDefined();
    });

    it('reads the simulated clock on top of the demo clock', () => {
      const clock: SimulatedClock[] = [{ id: 'SIM-CLOCK', advancedHours: 3 }];
      expect(simulatedNowMs(clock)).toBe(DEMO_NOW_MS + 3 * HOUR_MS);
      expect(simulatedNowMs([])).toBe(DEMO_NOW_MS);
    });
  });

  describe('stage moves', () => {
    const move = { reasonCode: '', isContact: true, score: 80, responded: true };

    it('blocks a backward move with no reason code, and allows it with one', () => {
      const blocked = validateStageMove({ ...move, from: 'SQL', to: 'MQL' });
      expect(blocked.reasonCode).toMatch(/cannot move backward without a reason code/);
      expect(validateStageMove({ ...move, from: 'SQL', to: 'MQL', reasonCode: 'Sales rejected' })).toEqual({});
    });

    it('treats every earlier stage as backward', () => {
      LIFECYCLE_STAGES.forEach((from, index) => {
        for (const to of LIFECYCLE_STAGES.slice(0, index)) {
          expect(isBackwardMove(from, to)).toBe(true);
          expect(validateStageMove({ ...move, from, to }).reasonCode).toBeDefined();
        }
      });
    });

    it('moves forward one stage at a time', () => {
      expect(validateStageMove({ ...move, from: 'Lead', to: 'SQL' }).to).toMatch(/one stage at a time/);
      expect(validateStageMove({ ...move, from: 'Lead', to: 'MQL' })).toEqual({});
    });

    it('lets a consumer skip the sales stages, and only them', () => {
      expect(stageTargets('Subscriber', false)).toEqual(['Customer']);
      expect(stageTargets('Advocate', false)).toEqual(['Subscriber', 'Customer']);
      expect(stageTargets('Lead', true)).toEqual(['MQL', 'Subscriber']);
    });

    it('holds a lead below the score, and an MQL with no response', () => {
      const low = validateStageMove({ ...move, from: 'Lead', to: 'MQL', score: MQL_SCORE_THRESHOLD - 1 });
      expect(low.to).toMatch(/score/);
      expect(validateStageMove({ ...move, from: 'MQL', to: 'SQL', responded: false }).to).toMatch(/sales response/);
    });

    it('asks for a stage and refuses the current one', () => {
      expect(validateStageMove({ ...move, from: 'Lead', to: '' }).to).toBeDefined();
      expect(validateStageMove({ ...move, from: 'Lead', to: 'Lead' }).to).toBeDefined();
    });

    it('routes a person reaching MQL and starts a fresh timer', () => {
      const plan = planStageMove(
        {
          person: { id: 'P1', lifecycleStage: 'Lead' },
          to: 'MQL',
          reasonCode: '',
          actorStakeholderId: 'S1',
          lead: lead({ respondedAt: DEMO_NOW_ISO }),
          rules: [rule({})],
        },
        DEMO_NOW_ISO,
      );
      expect(plan.log).toMatchObject({ from: 'Lead', to: 'MQL', reasonCode: '', origin: 'Stage change' });
      expect(plan.leadPatch).toMatchObject({ routedAt: DEMO_NOW_ISO, respondedAt: null, ruleId: 'R1', ownerStakeholderId: 'S1' });
    });

    it('leaves an MQL with no matching rule unrouted', () => {
      const plan = planStageMove(
        { person: { id: 'P1', lifecycleStage: 'Lead' }, to: 'MQL', reasonCode: '', actorStakeholderId: 'S1', lead: lead({}), rules: [] },
        DEMO_NOW_ISO,
      );
      expect(plan.leadPatch).toMatchObject({ mqlAt: DEMO_NOW_ISO, routedAt: null, ruleId: '' });
    });

    it('logs the reason only on a backward move', () => {
      const back = planStageMove(
        { person: { id: 'P1', lifecycleStage: 'SQL' }, to: 'Lead', reasonCode: 'No budget this year', actorStakeholderId: 'S1', rules: [] },
        DEMO_NOW_ISO,
      );
      expect(back.log.reasonCode).toBe('No budget this year');
      expect(back.leadPatch).toBeNull();
    });
  });

  describe('velocity', () => {
    const history = (individualId: string, days: number[]): StageChange[] => {
      const start = Date.parse('2026-01-01T00:00:00.000Z');
      const stages = ['Lead', 'MQL', 'SQL', 'Customer'] as const;
      return days.map((offset, index) => ({
        ...change({}),
        id: `${individualId}-${index}`,
        individualId,
        from: index === 0 ? null : stages[index - 1],
        to: stages[index],
        at: new Date(start + offset * 86_400_000).toISOString(),
      }));
    };

    it('reads each interval from the first time a stage was reached', () => {
      expect(personIntervals(history('P', [0, 10, 15, 45]))).toEqual({ entryToMql: 10, mqlToOpportunity: 5, opportunityToClose: 30 });
      expect(personIntervals(history('P', [0, 10]))).toEqual({ entryToMql: 10 });
      expect(personIntervals([])).toEqual({});
    });

    it('blanks a segment below the minimum and a thin step in a larger one', () => {
      const leads = ['A', 'B', 'C', 'D'].map((id) => lead({ id, individualId: id, source: id === 'D' ? 'Small' : 'Big' }));
      const log = [
        ...history('A', [0, 10, 20]),
        ...history('B', [0, 20, 30, 50]),
        ...history('C', [0, 30, 40]),
        ...history('D', [0, 5, 6, 7]),
      ];
      const [big, small] = velocityBySegment(leads, log, (l) => l.source, 3);
      expect(big).toMatchObject({ segment: 'Big', records: 3, belowMinimum: false });
      expect(big.averages.entryToMql).toBeCloseTo(20);
      expect(big.averages.mqlToOpportunity).toBeCloseTo(10);
      expect(big.averages.opportunityToClose).toBeNull();
      expect(small).toMatchObject({ segment: 'Small', records: 1, belowMinimum: true });
      expect(small.averages).toEqual({ entryToMql: null, mqlToOpportunity: null, opportunityToClose: null });
    });

    it('does not count a lead with no finished step as a record', () => {
      const leads = [lead({ id: 'A', individualId: 'A' })];
      const [row] = velocityBySegment(leads, history('A', [0]), () => 'S', 1);
      expect(row.records).toBe(0);
      expect(row.belowMinimum).toBe(true);
    });
  });

  describe('masking and roles', () => {
    const person = { name: 'Ana Costa', email: 'ana.costa@example.com', phone: '+1 555 0123' };

    it('keeps the name and masks the rest without the PII right', () => {
      const view = contactView(person, 'CMO');
      expect(view).toMatchObject({ email: maskEmail(person.email), phone: maskPhone(person.phone), masked: true });
      expect(view.searchText).toBe('Ana Costa');
      expect(view.searchText).not.toContain('example.com');
    });

    it('shows and searches the real values with the PII right', () => {
      const view = contactView(person, 'Campaign Manager');
      expect(view).toMatchObject({ email: person.email, phone: person.phone, masked: false });
      expect(view.searchText).toContain(person.email);
    });

    it('maps the spec roles to the named app roles', () => {
      expect(SALES_OWNER_ROLE).toBe('Campaign Manager');
      expect(SALES_MANAGER_ROLE).toBe('CMO');
      expect(canEditTriggers('Campaign Manager')).toBe(true);
      expect(canConfigureRouting('Platform Admin')).toBe(true);
      expect(canConfigureRouting('Campaign Manager')).toBe(false);
      expect(canSetSla('CMO')).toBe(true);
      expect(canSetSla('Campaign Manager')).toBe(false);
      for (const check of [canEditTriggers, canConfigureRouting, canSetSla, canLogResponse, canChangeStage]) {
        expect(check('Executive')).toBe(false);
        expect(check('Internal Comms Manager')).toBe(false);
      }
    });

    it('formats a share to one decimal place', () => {
      expect(fmtShare(0.8)).toBe('80.0%');
      expect(fmtShare(2 / 3)).toBe('66.7%');
    });
  });

  describe('scope and tiles', () => {
    it('filters a lead by brand, business unit and region', () => {
      const target = lead({});
      expect(leadInScope(target, {})).toBe(true);
      expect(leadInScope(target, { brandId: 'B2' })).toBe(false);
      expect(leadInScope(target, { businessUnitId: 'U2' })).toBe(false);
      expect(leadInScope(target, { regionId: 'REG-AMER' })).toBe(false);
    });

    it('shows B2B tiles only where leads apply, with a share to one decimal', () => {
      const previews = [{ matched: 3, receive: 2, skipped: 1, reasons: [] }];
      const b2c = automationTiles({ previews, leads: [], rows: [], nowMs: DEMO_NOW_MS, showsLeads: false });
      expect(b2c.map((t) => t.name)).toEqual(['Consent pass rate']);
      expect(b2c[0].valueText).toBe('66.7%');
      expect(automationTiles({ previews, leads: [], rows: [], nowMs: DEMO_NOW_MS, showsLeads: true })).toHaveLength(4);
    });
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

describe('M7.2 through the mounted page', () => {
  const db = getPackDB('default');
  const edb = getEnterpriseDB('default');
  const customer = getCustomerDataSeed('default');
  const seed = getAutomationSeed('default');
  const ctx = contextFor('default');
  const rows = slaRows(seed.leads, customer.individuals, seed.slaPolicies, DEMO_NOW_MS);
  const breached = rows.find((r) => r.status.state === 'Breached')!;
  const inside = rows.find((r) => r.status.state === 'Inside target')!;
  const answered = rows.find((r) => r.status.state === 'Answered')!;
  const b2cBrand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C')!;
  const b2bBrand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B')!;
  const failedSource = customer.connectors.find((c) => c.status === 'Failed')!;
  const runnable = seed.triggers.find(
    (t) => t.status === 'Active' && t.eventSource !== failedSource.id && previewTrigger(t, ctx).skipped > 0,
  )!;
  const blocked = seed.triggers.find((t) => t.status === 'Active' && t.eventSource === failedSource.id)!;
  const [conflict] = ruleConflicts(seed.rules, seed.leads, DEMO_NOW_MS);

  const view = {} as {
    triggers: Trigger[];
    runs: TriggerRun[];
    rules: RoutingRule[];
    leads: Lead[];
    log: StageChange[];
    individuals: Individual[];
    enforcement: EnforcementLogEntry[];
    notifications: Notification[];
  };

  function Probe() {
    view.triggers = useCollection<Trigger>(AUTOMATION_COLLECTIONS.triggers, seed.triggers).records;
    view.runs = useCollection<TriggerRun>(AUTOMATION_COLLECTIONS.runs, seed.runs).records;
    view.rules = useCollection<RoutingRule>(AUTOMATION_COLLECTIONS.rules, seed.rules).records;
    view.leads = useCollection<Lead>(AUTOMATION_COLLECTIONS.leads, seed.leads).records;
    view.log = useCollection<StageChange>(AUTOMATION_COLLECTIONS.stageLog, seed.stageLog).records;
    view.individuals = useCollection<Individual>(DATA_COLLECTIONS.individuals, customer.individuals).records;
    view.enforcement = useCollection<EnforcementLogEntry>(DATA_COLLECTIONS.enforcementLog, NO_ENTRIES).records;
    view.notifications = useCollection<Notification>('notifications', getSeedDB().notifications).records;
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
          h(
            DataProvider,
            null,
            h(TooltipProvider, null, h(ScopeTo, { scope, children: h(AutomationPage) }), h(Probe), h(AutomationControls)),
          ),
        ),
      ),
    );

  const mount = (path = '/automation', role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(tree(path, scope) as never);
  };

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
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  /* ADMIN-002: the SLA clock moves from Administration > Demo controls, after a confirm. */
  const passTime = (name: string) => {
    fireEvent.click(within(screen.getByRole('group', { name: 'Lifecycle automation' })).getByRole('button', { name }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Move' }));
  };
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const dialog = () => screen.getByRole('dialog');
  const nameOf = (id: string) => customer.individuals.find((p) => p.id === id)?.name as string;
  const slaAlerts = () => view.notifications.filter((n) => n.id.startsWith('NTF-SLA-'));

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

  it('shows the active scope in the header and the governed tiles', () => {
    mount('/automation', 'CMO', { brandId: b2bBrand.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2bBrand.name}`))).toBeInTheDocument();
    expect(screen.getAllByTestId('governed-tile').length).toBe(4);
  });

  describe('FR-7.2.01 triggers', () => {
    it('will not save a trigger with no event source, and keeps what was entered', () => {
      mount('/automation?tab=triggers', 'Campaign Manager', { brandId: b2cBrand.id });
      const before = view.triggers.length;
      click('New trigger');
      type('Name', 'Test welcome');
      type('Message', 'Test message');
      pick('Trigger type', /Sign-up/);
      const persona = optionsOf('Persona')[0];
      pick('Persona', persona);
      click('Save trigger');

      expect(view.triggers).toHaveLength(before);
      expect(within(dialog()).getAllByText(/A trigger with no event source cannot be saved/).length).toBe(2);
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('1 item to fix');
      expect(screen.getByLabelText('Name')).toHaveValue('Test welcome');
    });

    it('saves the same trigger once it has an event source', () => {
      mount('/automation?tab=triggers', 'Campaign Manager', { brandId: b2cBrand.id });
      const before = view.triggers.length;
      click('New trigger');
      type('Name', 'Test welcome');
      type('Message', 'Test message');
      pick('Trigger type', /Sign-up/);
      pick('Persona', optionsOf('Persona')[0]);
      pick('Event source', /Web and app events/);
      click('Save trigger');

      expect(view.triggers).toHaveLength(before + 1);
      expect(view.triggers[0]).toMatchObject({ name: 'Test welcome', brandId: b2cBrand.id, typeId: 'sign-up' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('offers a B2C brand no MQL routing, and a B2B brand only that', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=triggers', 'Campaign Manager', { brandId: b2cBrand.id });
      click('New trigger');
      const consumer = optionsOf('Trigger type');
      expect(consumer.some((o) => o.startsWith('Win-back'))).toBe(true);
      expect(consumer.some((o) => o.startsWith('Subscription'))).toBe(true);
      expect(consumer.some((o) => o.startsWith('MQL routing'))).toBe(false);
      cleanup();

      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=triggers', 'Campaign Manager', { brandId: b2bBrand.id });
      click('New trigger');
      expect(optionsOf('Trigger type').every((o) => o.startsWith('MQL routing'))).toBe(true);
    });

    it('shows who would receive and who is skipped on the list', () => {
      mount('/automation?tab=triggers');
      const preview = previewTrigger(runnable, ctx);
      const line = within(row('automation-triggers', runnable.id));
      expect(line.getAllByText(String(preview.receive)).length).toBeGreaterThan(0);
      expect(line.getAllByText(String(preview.skipped)).length).toBeGreaterThan(0);
    });

    it('writes the enforcement entry and a run when a simulated run happens', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=triggers', 'Campaign Manager');
      const preview = previewTrigger(runnable, ctx);
      fireEvent.click(within(row('automation-triggers', runnable.id)).getByRole('button', { name: 'Consent check' }));
      expect(within(dialog()).getByTestId('consent-counts')).toHaveTextContent(`Skipped${preview.skipped}`);
      expect(within(dialog()).getByText(/Simulated, nothing is sent/)).toBeInTheDocument();
      expect(view.enforcement).toHaveLength(0);
      click('Run simulated message');

      expect(view.enforcement).toHaveLength(1);
      expect(view.enforcement[0]).toMatchObject({
        gate: 'Lifecycle message',
        brandId: runnable.brandId,
        channel: runnable.channel,
        subject: runnable.name,
        checked: preview.matched,
        removed: preview.skipped,
      });
      expect(view.runs).toHaveLength(1);
      expect(view.runs[0]).toMatchObject({ triggerId: runnable.id, received: preview.receive });
      expect(row('automation-runs', view.runs[0].id)).toBeInTheDocument();
    });

    it('will not run a trigger whose event source has failed', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=triggers', 'Campaign Manager');
      fireEvent.click(within(row('automation-triggers', blocked.id)).getByRole('button', { name: 'Consent check' }));
      expect(within(dialog()).getByTestId('run-blockers')).toHaveTextContent(failedSource.name);
      const run = within(dialog()).getByRole('button', { name: 'Run simulated message' });
      expect(run).toBeDisabled();
      fireEvent.click(run);
      expect(view.enforcement).toHaveLength(0);
    });

    it('keeps the library read-only for a viewing role', () => {
      mount('/automation?tab=triggers', 'Executive');
      expect(screen.queryByRole('button', { name: 'New trigger' })).not.toBeInTheDocument();
      fireEvent.click(within(row('automation-triggers', runnable.id)).getByRole('button', { name: 'Consent check' }));
      expect(screen.queryByRole('button', { name: 'Run simulated message' })).not.toBeInTheDocument();
    });

    it('filters the library by the brand in scope', () => {
      mount('/automation?tab=triggers', 'CMO', { brandId: b2cBrand.id });
      const shown = screen.getAllByTestId('automation-triggers-row').map((r) => r.getAttribute('data-row-id'));
      expect(shown.sort()).toEqual(seed.triggers.filter((t) => t.brandId === b2cBrand.id).map((t) => t.id).sort());
    });
  });

  describe('FR-7.2.02 lead routing', () => {
    it('shows the conflict warning naming both rules', () => {
      mount('/automation?tab=routing');
      const [first, second] = conflict.ruleIds.map((id) => seed.rules.find((r) => r.id === id)?.name as string);
      const warning = screen.getByTestId('rule-conflict');
      expect(warning).toHaveTextContent(first);
      expect(warning).toHaveTextContent(second);
      expect(warning).toHaveTextContent(conflict.territories[0]);
    });

    it('shows each rule’s 30 day count', () => {
      mount('/automation?tab=routing');
      expect(screen.getByRole('button', { name: /Would have routed, last 30 days/ })).toBeInTheDocument();
      for (const r of seed.rules) {
        const count = wouldHaveRouted(r, seed.leads, DEMO_NOW_MS);
        expect(within(row('automation-rules', r.id)).getAllByText(String(count)).length).toBeGreaterThan(0);
      }
    });

    /* XC-020, AUTO-004: the Platform Admin's routing changes wait for a VP, so the CRM admin who applies them at once is the CMO. */
    it('warns while a new rule forms an overlap, and the saved rule joins the warnings', () => {
      mount('/automation?tab=routing', 'CMO', { brandId: seed.rules.find((r) => r.id === conflict.ruleIds[0])?.brandId });
      const before = screen.getAllByTestId('rule-conflict').length;
      click('New rule');
      type('Name', 'Overlapping rule');
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: conflict.territories[0] }));
      expect(within(dialog()).getByTestId('draft-conflict')).toBeInTheDocument();
      click('Save rule');
      expect(screen.getAllByTestId('rule-conflict').length).toBeGreaterThan(before);
    });

    it('asks for a territory or an account before saving', () => {
      mount('/automation?tab=routing', 'Platform Admin', { brandId: b2bBrand.id });
      const before = view.rules.length;
      click('New rule');
      type('Name', 'Nowhere');
      click('Save rule');
      expect(view.rules).toHaveLength(before);
      expect(within(dialog()).getAllByText(/Choose at least one territory/).length).toBe(2);
    });

    it('needs the rule name typed before deleting a rule with routed leads', () => {
      mount('/automation?tab=routing', 'CMO');
      const target = seed.rules.find((r) => seed.leads.some((l) => l.ruleId === r.id)) as RoutingRule;
      click(`Delete ${target.name}`);
      const confirm = screen.getByRole('button', { name: 'Delete rule' });
      expect(confirm).toBeDisabled();
      fireEvent.click(confirm);
      expect(view.rules.some((r) => r.id === target.id)).toBe(true);
      type('Type the rule name', target.name);
      fireEvent.click(screen.getByRole('button', { name: 'Delete rule' }));
      expect(view.rules.some((r) => r.id === target.id)).toBe(false);
    });

    it('shows a B2C scope no routing, with one line and one action', () => {
      mount('/automation?tab=routing', 'CMO', { brandId: b2cBrand.id });
      expect(screen.getByText('Lead routing is for B2B and mixed brands')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open triggers' })).toBeInTheDocument();
      expect(screen.queryByTestId('automation-rules-row')).not.toBeInTheDocument();
    });

    it('hides rule editing from a role that cannot configure routing', () => {
      mount('/automation?tab=routing', 'Campaign Manager');
      expect(screen.queryByRole('button', { name: 'New rule' })).not.toBeInTheDocument();
    });
  });

  describe('FR-7.2.03 SLA', () => {
    it('turns the breached lead red and leaves the others alone', () => {
      mount('/automation?tab=sla');
      const name = within(row('automation-sla', breached.id)).getByText(nameOf(breached.lead.individualId));
      expect(name).toHaveClass('text-destructive');
      expect(within(row('automation-sla', breached.id)).getByText('Breached')).toHaveClass('text-destructive');
      expect(within(row('automation-sla', inside.id)).getByText('Inside target')).toHaveClass('text-warning');
      expect(within(row('automation-sla', answered.id)).getByText('Answered')).toHaveClass('text-success');
      expect(within(row('automation-sla', inside.id)).getByText(nameOf(inside.lead.individualId))).not.toHaveClass('text-destructive');
    });

    it('says which roles stand in for the sales owner and manager', () => {
      mount('/automation?tab=sla');
      const owner = db.stakeholders.find((s) => s.role === SALES_OWNER_ROLE)?.name as string;
      const manager = db.stakeholders.find((s) => s.role === SALES_MANAGER_ROLE)?.name as string;
      expect(screen.getByText(new RegExp(`Sales owner maps to Campaign Manager \\(${owner}\\)`))).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`manager maps to CMO \\(${manager}\\)`))).toBeInTheDocument();
    });

    it('notifies the owner and manager once each, whatever re-renders', () => {
      const { rerender } = mount('/automation?tab=sla');
      expect(slaAlerts()).toHaveLength(2);
      for (let i = 0; i < 3; i += 1) rerender(tree('/automation?tab=sla', {}) as never);
      passTime('Simulate 1 hour passing');
      passTime('Simulate 1 hour passing');
      expect(slaAlerts()).toHaveLength(2);
      const recipients = slaAlerts().map((n) => n.recipientStakeholderId).sort();
      expect(recipients).toEqual(
        [breached.lead.ownerStakeholderId, db.stakeholders.find((s) => s.role === SALES_MANAGER_ROLE)?.id].sort(),
      );
    });

    it('raises nothing new on a reload, because the stored rows are the key', () => {
      mount('/automation?tab=sla');
      passTime('Simulate 1 hour passing');
      expect(slaAlerts()).toHaveLength(2);
      cleanup();
      mount('/automation?tab=sla');
      expect(slaAlerts()).toHaveLength(2);
    });

    it('breaches the inside lead when simulated time passes, and alerts once each', () => {
      mount('/automation?tab=sla');
      expect(slaAlerts()).toHaveLength(2);
      expect(screen.getByTestId('sla-clock')).toHaveTextContent('Demo clock');
      passTime('Simulate 24 hours passing');
      expect(screen.getByTestId('sla-clock')).toHaveTextContent('Simulated, 24 h past the demo clock');
      expect(within(row('automation-sla', inside.id)).getByText('Breached')).toBeInTheDocument();
      expect(slaAlerts()).toHaveLength(4);
    });

    it('stops the timer on a simulated Salesforce response', () => {
      mount('/automation?tab=sla');
      const elapsed = (id: string) => within(row('automation-sla', id)).getAllByRole('cell')[5].textContent;
      click(`Simulate Salesforce response for ${nameOf(inside.lead.individualId)}`);

      const stored = view.leads.find((l) => l.id === inside.id) as Lead;
      expect(stored.respondedAt).toBe(new Date(DEMO_NOW_MS).toISOString());
      expect(stored.responseSource).toMatch(/simulated/i);
      expect(within(row('automation-sla', inside.id)).getByText('Answered')).toBeInTheDocument();
      expect(within(row('automation-sla', inside.id)).getByText('Stopped')).toBeInTheDocument();

      const stopped = elapsed(inside.id);
      passTime('Simulate 24 hours passing');
      expect(elapsed(inside.id)).toBe(stopped);
      expect(within(row('automation-sla', inside.id)).getByText('Answered')).toBeInTheDocument();
      expect(slaAlerts().some((n) => n.subjectId === inside.id)).toBe(false);
    });

    it('turns a breached lead late, not red, once answered', () => {
      mount('/automation?tab=sla');
      click(`Simulate Salesforce response for ${nameOf(breached.lead.individualId)}`);
      expect(within(row('automation-sla', breached.id)).getByText('Answered late')).toBeInTheDocument();
      expect(within(row('automation-sla', breached.id)).getByText(nameOf(breached.lead.individualId))).not.toHaveClass('text-destructive');
    });

    it('lets sales operations change a target, which moves the timers', () => {
      mount('/automation?tab=sla', 'CMO');
      const label = `Target hours for ${db.brands.find((b) => b.id === breached.lead.brandId)?.name}`;
      type(label, '0');
      fireEvent.click(within(screen.getByLabelText(label).closest('tr') as HTMLElement).getByRole('button', { name: 'Save target' }));
      expect(screen.getByText('Enter a target from 1 to 168 hours.')).toBeInTheDocument();
      type(label, '48');
      fireEvent.click(within(screen.getByLabelText(label).closest('tr') as HTMLElement).getByRole('button', { name: 'Save target' }));
      expect(within(row('automation-sla', breached.id)).getByText('Inside target')).toBeInTheDocument();
    });

    it('offers no response or target control to a viewing role', () => {
      mount('/automation?tab=sla', 'Executive');
      expect(screen.queryByRole('button', { name: /Simulate Salesforce response/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save target' })).not.toBeInTheDocument();
      /* ADMIN-002: the clock moves only from the demo panel, never on the page. */
      const panel = screen.getByRole('group', { name: 'Lifecycle automation' });
      expect(screen.getAllByRole('button', { name: /hours? passing/ }).every((b) => panel.contains(b))).toBe(true);
    });

    it('labels the Salesforce feed state', () => {
      mount('/automation?tab=sla');
      expect(screen.getByTestId('crm-state')).toHaveTextContent('Healthy');
    });
  });

  describe('FR-7.2.04 lifecycle stages', () => {
    const sqlLead = seed.leads.find(
      (l) => customer.individuals.find((p) => p.id === l.individualId)?.lifecycleStage === 'SQL',
    ) as Lead;
    const person = customer.individuals.find((p) => p.id === sqlLead.individualId) as Individual;
    const openRecord = (id: string) =>
      fireEvent.click(within(row('automation-contacts', id)).getByRole('button', { name: nameOf(id) }));

    it('shows each contact’s stage on the list and the record', () => {
      mount('/automation?tab=stages');
      expect(within(row('automation-contacts', person.id)).getByText('SQL')).toBeInTheDocument();
      openRecord(person.id);
      expect(within(dialog()).getByTestId('record-stage')).toHaveTextContent('SQL');
    });

    it('blocks a backward move with no reason code', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=stages', 'Campaign Manager');
      const logged = view.log.length;
      openRecord(person.id);
      pick('New stage', /MQL \(backward\)/);
      click('Save stage');

      expect(within(dialog()).getAllByText(/cannot move backward without a reason code/).length).toBe(2);
      expect(view.individuals.find((p) => p.id === person.id)?.lifecycleStage).toBe('SQL');
      expect(view.log).toHaveLength(logged);
    });

    it('moves backward with a reason code, logs it, and writes only the stage', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=stages', 'Campaign Manager');
      const logged = view.log.length;
      openRecord(person.id);
      pick('New stage', /Lead \(backward\)/);
      pick('Reason code', 'Sales rejected');
      click('Save stage');

      const stored = view.individuals.find((p) => p.id === person.id) as Individual;
      expect(stored).toEqual({ ...person, lifecycleStage: 'Lead' });
      expect(view.log).toHaveLength(logged + 1);
      expect(view.log[0]).toMatchObject({ individualId: person.id, from: 'SQL', to: 'Lead', reasonCode: 'Sales rejected', origin: 'Stage change' });
      expect(within(row('automation-contacts', person.id)).getByText('Lead')).toBeInTheDocument();
    });

    it('starts a routed timer when a contact moves back into MQL', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=stages', 'Campaign Manager');
      openRecord(person.id);
      pick('New stage', /MQL \(backward\)/);
      pick('Reason code', 'Data correction');
      click('Save stage');
      const stored = view.leads.find((l) => l.id === sqlLead.id) as Lead;
      expect(stored.respondedAt).toBeNull();
      expect(stored.routedAt).toBe(new Date(DEMO_NOW_MS).toISOString());
    });

    it('will not make an unanswered MQL an SQL until Salesforce responds', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=stages', 'Campaign Manager');
      const id = breached.lead.individualId;
      openRecord(id);
      pick('New stage', 'SQL');
      click('Save stage');
      expect(view.individuals.find((p) => p.id === id)?.lifecycleStage).toBe('MQL');
      expect(within(dialog()).getAllByText(/logged sales response/).length).toBe(2);
    });

    it('offers no move to a viewing role', () => {
      mount('/automation?tab=stages', 'Executive');
      openRecord(person.id);
      expect(screen.queryByRole('combobox', { name: 'New stage' })).not.toBeInTheDocument();
      expect(within(dialog()).getByText(/Your role can read stages/)).toBeInTheDocument();
    });

    it('shows no household column for a B2B brand', () => {
      mount('/automation?tab=stages', 'CMO', { brandId: b2bBrand.id });
      expect(screen.queryByRole('button', { name: 'Household' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Account' })).toBeInTheDocument();
    });

    it('shows no account column for a B2C brand', () => {
      mount('/automation?tab=stages', 'CMO', { brandId: b2cBrand.id });
      expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Household' })).toBeInTheDocument();
    });
  });

  describe('FR-7.2.05 velocity', () => {
    const report = velocityBySegment(seed.leads, seed.stageLog, (l) => l.source);
    const below = report.find((r) => r.belowMinimum)!;
    const full = report.find((r) => !r.belowMinimum)!;

    it('shows no averages on a segment below the minimum', () => {
      mount('/automation?tab=velocity');
      const line = row('automation-velocity', below.id);
      expect(within(line).getByTestId('below-minimum')).toHaveTextContent('Below the minimum');
      expect(within(line).getAllByText('No average')).toHaveLength(3);
      expect(line.textContent).not.toMatch(/days/);
    });

    it('shows averages on a segment above it', () => {
      mount('/automation?tab=velocity');
      const line = row('automation-velocity', full.id);
      expect(line.textContent).toContain(`${full.averages.entryToMql?.toFixed(1)} days`);
      expect(within(line).queryByTestId('below-minimum')).not.toBeInTheDocument();
    });

    it('exports nothing where no average shows', () => {
      mount('/automation?tab=velocity');
      click('Export CSV');
      const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      const line = exported.find((r) => r['Lead source'] === below.segment);
      expect(line).toMatchObject({ 'Entry to MQL': '', 'MQL to opportunity': '', 'Opportunity to close': '' });
    });

    it('recuts by another segment', () => {
      mount('/automation?tab=velocity');
      pick('Segment by', 'Account tier');
      expect(screen.getAllByTestId('automation-velocity-row').map((r) => r.getAttribute('data-row-id')).sort()).toEqual(['Tier 1', 'Tier 2', 'Tier 3']);
    });

    it('says how opportunity and close are read', () => {
      mount('/automation?tab=velocity');
      expect(screen.getByText(/opportunity reads as\s+SQL and close reads as Customer/)).toBeInTheDocument();
    });

    it('shows a B2C scope no velocity', () => {
      mount('/automation?tab=velocity', 'CMO', { brandId: b2cBrand.id });
      expect(screen.getByText('Velocity tracks the B2B funnel from entry to close')).toBeInTheDocument();
    });
  });

  describe('masking', () => {
    const lead = breached.lead;
    const person = customer.individuals.find((p) => p.id === lead.individualId) as Individual;

    it('keeps the real email and phone out of the DOM without the PII right', () => {
      const { container } = mount('/automation?tab=stages', 'CMO');
      const line = row('automation-contacts', person.id);
      expect(within(line).getByText(person.name)).toBeInTheDocument();
      expect(line.textContent).toContain(maskEmail(person.email));
      expect(container.innerHTML).not.toContain(person.email);
      expect(container.innerHTML).not.toContain(person.phone);
    });

    it('masks on the routing list and on the record', () => {
      const { container } = mount('/automation?tab=routing', 'CMO');
      expect(container.innerHTML).not.toContain(person.email);
      cleanup();

      mount('/automation?tab=stages', 'CMO');
      fireEvent.click(within(row('automation-contacts', person.id)).getByRole('button', { name: person.name }));
      expect(dialog().innerHTML).not.toContain(person.email);
      expect(dialog().innerHTML).not.toContain(person.phone);
      expect(within(dialog()).getAllByText(maskPhone(person.phone)).length).toBeGreaterThan(0);
    });

    it('finds no match on a masked value', () => {
      mount('/automation?tab=stages', 'CMO');
      type('Search automation-contacts', person.email);
      expect(screen.queryAllByTestId('automation-contacts-row')).toHaveLength(0);
      type('Search automation-contacts', maskEmail(person.email));
      expect(screen.queryAllByTestId('automation-contacts-row')).toHaveLength(0);
      type('Search automation-contacts', person.name);
      expect(row('automation-contacts', person.id)).toBeInTheDocument();
    });

    it('exports the masked values', () => {
      mount('/automation?tab=stages', 'CMO');
      fireEvent.click(screen.getAllByRole('button', { name: 'Export CSV' })[0]);
      const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      const line = exported.find((r) => r.Contact === person.name);
      expect(line?.Email).toBe(maskEmail(person.email));
      expect(JSON.stringify(exported)).not.toContain(person.email);
    });

    it('shows, searches and exports the real values with the PII right', () => {
      holdEveryBrand('Campaign Manager');
      mount('/automation?tab=stages', 'Campaign Manager');
      expect(row('automation-contacts', person.id).textContent).toContain(person.email);
      type('Search automation-contacts', person.email);
      expect(row('automation-contacts', person.id)).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole('button', { name: 'Export CSV' })[0]);
      const exported = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      expect(exported.find((r) => r.Contact === person.name)?.Email).toBe(person.email);
    });

    it('writes no email or phone into an alert', () => {
      mount('/automation?tab=sla');
      expect(slaAlerts()).toHaveLength(2);
      expect(slaAlerts().every((n) => !n.message.includes('@') && !n.message.includes(person.phone))).toBe(true);
    });
  });
});
