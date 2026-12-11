/**
 * M3.3 Behaviour Analytics and Personas: each FR's acceptance check and SC-06,
 * proved on every pack, then again through the mounted page where the check is a
 * block or a behaviour a person sees.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { MQL_SCORE_THRESHOLD, getAutomationSeed, type Lead } from '@/data/enterprise/automation';
import { BRAND_COLLECTIONS, PERSONA_ROLE_TYPES, getBrandMarketSeed, type PersonaProfile } from '@/data/enterprise/brandMarket';
import {
  CRM_ADMIN_ROLES,
  DRIFT_BASELINE_WEEKS,
  ENGAGEMENT_EVENT,
  MARKETING_ANALYST_ROLE,
  PERSONA_COLLECTIONS,
  SERIES_WEEKS,
  TIMELINE_PERIODS,
  activationBlockers,
  activeEvents,
  approvalBlockers,
  approvalFor,
  approvalRecord,
  assertPersonaLinks,
  baselineOf,
  behaviourFields,
  behaviourTimeline,
  behaviourUnit,
  brandsInScope,
  canApproveScoring,
  canEditEvents,
  canEditProfile,
  canEditScoring,
  canTypeBehaviour,
  checkAgainstPlan,
  closeReviewBlockers,
  crossingKey,
  crossingsOf,
  decayFactor,
  draftFromRuleSet,
  driftActionBlockers,
  driftCases,
  driftDecision,
  editPatch,
  emptyEventDraft,
  emptyRuleSetDraft,
  eventFromDraft,
  filterPersonaViews,
  fmtCount,
  getPersonasSeed,
  hasEventData,
  isPersonaOwner,
  lastFullWeekEnding,
  liveSeries,
  openAlerts,
  personaExportRows,
  personaTiles,
  personaViews,
  previewRuleSet,
  publishBlockers,
  publishPatch,
  publishedPosition,
  replacedBy,
  roleTypesFor,
  ruleSetApplying,
  scoreLead,
  simulateWeek,
  submitBlockers,
  suggestedAction,
  timelineTiles,
  typedEntryBlockers,
  validateEventDraft,
  validateProfileDraft,
  validateRuleSetDraft,
  BLANK_PERSONA_VIEW,
  type DriftDecision,
  type EventDefinition,
  type LeadFacts,
  type PersonaEventSeries,
  type ScoringApproval,
  type ScoringRuleSet,
  type TimelinePeriodId,
} from '@/data/enterprise/personas';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import { RoleProvider, useRole, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import PersonasPage from '@/pages/PersonasPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* jsdom has no layout, so ResponsiveContainer would measure zero. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const NO_UNITS = new Map<string, Set<string>>();
const DAY_MS = 86_400_000;

/** A series with a flat baseline of 100, then the given weeks. */
const flat = (...after: number[]): number[] => [...Array.from({ length: DRIFT_BASELINE_WEEKS }, () => 100), ...after];

const series = (weekly: number[], patch: Partial<PersonaEventSeries> = {}): PersonaEventSeries => ({
  id: 'SER-A',
  personaId: 'PER-A',
  brandId: 'BRD-A',
  eventName: 'event_a',
  weekly,
  firstWeekEnding: '2026-02-15',
  simulatedWeeks: 0,
  ...patch,
});

const definition = (patch: Partial<EventDefinition> = {}): EventDefinition => ({
  id: 'EVD-A',
  personaId: 'PER-A',
  name: 'event_a',
  property: 'value',
  threshold: 25,
  status: 'Active',
  ...patch,
});

describe.each(PACKS)('M3.3 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const seed = getPersonasSeed(pack);
  const market = getBrandMarketSeed(pack);
  const { cases } = seed;
  const leads = getAutomationSeed(pack).leads;
  const ctx = { events: seed.events, series: seed.series, typed: seed.typed, plan: seed.trackingPlan };
  const drift = driftCases({ events: seed.events, series: seed.series, decisions: seed.decisions });
  const inputs = { leads, facts: seed.leadFacts, profiles: market.personas };

  it('links every record to something real', () => {
    expect(assertPersonaLinks(seed, db)).toEqual([]);
  });

  it('is memoised, so a seed array is a stable reference for the store', () => {
    expect(getPersonasSeed(pack)).toBe(seed);
  });

  it('seeds a tracking plan for both models, and every active definition is in it', () => {
    expect(seed.trackingPlan.some((e) => e.name === ENGAGEMENT_EVENT)).toBe(true);
    expect(seed.trackingPlan.some((e) => e.applies === 'B2B')).toBe(true);
    expect(seed.trackingPlan.some((e) => e.applies === 'B2C')).toBe(true);
    for (const event of seed.events.filter((e) => e.status === 'Active')) {
      expect(checkAgainstPlan(event, seed.trackingPlan).warning).toBe('');
    }
  });

  it('gives every persona events in its own business model', () => {
    for (const profile of market.personas) {
      const own = activeEvents(profile.id, seed.events);
      expect(own.length).toBeGreaterThan(0);
      for (const event of own) {
        expect(seed.trackingPlan.find((e) => e.name === event.name)?.applies).toBe(profile.businessModel);
      }
    }
  });

  it('FR-3.3.02: seeds a draft event that is not in the plan, and it cannot go active', () => {
    const undefinedEvent = seed.events.find((e) => e.id === cases.undefinedEventId) as EventDefinition;
    expect(undefinedEvent.status).toBe('Draft');
    expect(checkAgainstPlan(undefinedEvent, seed.trackingPlan).inPlan).toBe(false);
    expect(activationBlockers(undefinedEvent, seed.trackingPlan)).toHaveLength(1);
  });

  it('SC-06: a persona carries a business-model tag and a role type of that model', () => {
    for (const profile of market.personas) {
      expect(roleTypesFor(profile.businessModel)).toContain(profile.roleType);
      expect(db.stakeholders.some((s) => s.id === profile.ownerStakeholderId)).toBe(true);
    }
  });

  it('SC-06: a persona shared by two brands has separate behaviour figures for each', () => {
    const shared = market.personas.find((p) => p.id === cases.driftingPersonaId) as PersonaProfile;
    expect(shared.behaviour.length).toBeGreaterThanOrEqual(2);
    const [first, second] = shared.behaviour.map((b) => behaviourFields(shared.id, b, ctx));
    const figure = (fields: typeof first, id: string) => fields.find((f) => f.id === id)?.value;
    expect(figure(first, 'engagement')).not.toEqual(figure(second, 'engagement'));
    expect(figure(first, 'weeklyEvents')).not.toEqual(figure(second, 'weeklyEvents'));
  });

  it('FR-3.3.01: behaviour is computed where event data exists, and each computed field names its source', () => {
    for (const profile of market.personas.filter((p) => p.id !== cases.noDataPersonaId)) {
      for (const behaviour of profile.behaviour) {
        const fields = behaviourFields(profile.id, behaviour, ctx);
        expect(fields.every((f) => f.origin === 'Computed')).toBe(true);
        for (const field of fields) {
          expect(field.sourceEvents.length).toBeGreaterThan(0);
          expect(field.window).toMatch(/\d{4} to .*\d{4} \(\d+ weeks\)/);
        }
      }
    }
  });

  it('FR-3.3.01: a persona with no event data is typed, and shows no source', () => {
    const profile = market.personas.find((p) => p.id === cases.noDataPersonaId) as PersonaProfile;
    expect(hasEventData(profile.id, profile.behaviour[0].brandId, ctx)).toBe(false);
    const [summary] = behaviourFields(profile.id, profile.behaviour[0], ctx);
    expect(summary.origin).toBe('Typed');
    expect(summary.sourceEvents).toEqual([]);
    expect(summary.value).toBe(db.customerPersonas.find((p) => p.id === profile.id)?.behavioral);
    /* The second brand has nothing typed yet, so it says so rather than copying. */
    const [other] = behaviourFields(profile.id, profile.behaviour[1], ctx);
    expect(other.origin).toBe('Not set');
  });

  it('FR-3.3.04: seeds exactly one open alert, on one brand of the drifting persona', () => {
    const open = openAlerts(drift);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      personaId: cases.driftingPersonaId,
      brandId: cases.driftingBrandId,
      eventName: cases.driftingEvent,
    });
    expect(cases.quietBrandId).not.toBe(cases.driftingBrandId);
    expect(openAlerts(drift, cases.driftingPersonaId, cases.quietBrandId)).toEqual([]);
  });

  it('FR-3.3.04: the same metric has an earlier crossing, acknowledged, that the open alert follows', () => {
    const history = drift.filter((c) => c.personaId === cases.driftingPersonaId && c.eventName === cases.driftingEvent);
    expect(history.map((c) => c.state)).toEqual(['Acknowledged', 'Open']);
    expect(history[0].id).toBe(cases.acknowledgedKey);
    expect(history[0].id).not.toBe(history[1].id);
  });

  it('FR-3.3.04: a persona one week beyond its threshold is watched, not alerted', () => {
    const watching = drift.filter((c) => c.personaId === cases.watchingPersonaId);
    expect(watching.map((c) => c.state)).toEqual(['Watching']);
    expect(watching[0].weeksBeyond).toBe(1);
  });

  it('SC-06: every persona reaches the page with a separate view of each brand', () => {
    const units = new Map(db.brands.map((b) => [b.id, new Set<string>()]));
    const views = personaViews(market.personas, db.customerPersonas, {}, units, ctx, drift);
    expect(views).toHaveLength(db.customerPersonas.length);
    for (const view of views) {
      expect(new Set(view.brands.map((b) => b.brandId)).size).toBe(view.brands.length);
      expect(view.brands.length).toBeGreaterThanOrEqual(2);
    }
    expect(views.reduce((total, v) => total + v.alertCount, 0)).toBe(1);
  });

  it('FR-3.3.03: every series has enough history for the longest period and its overlay', () => {
    const longest = Math.max(...TIMELINE_PERIODS.map((p) => p.weeks));
    expect(SERIES_WEEKS).toBeGreaterThanOrEqual(longest * 2);
    expect(seed.series.every((s) => s.weekly.length === SERIES_WEEKS)).toBe(true);
    const timeline = behaviourTimeline(liveSeries(cases.driftingPersonaId, cases.driftingBrandId, ctx), '13w');
    expect(timeline.points).toHaveLength(13);
    expect(timeline.totals.previous).not.toBeNull();
    expect(timeline.points[timeline.points.length - 1].weekEnding).toBe(lastFullWeekEnding());
  });

  it('FR-3.3.05: seeds a published set with an approval record and a draft without one', () => {
    const published = seed.ruleSets.find((r) => r.id === cases.publishedRuleSetId) as ScoringRuleSet;
    const draft = seed.ruleSets.find((r) => r.id === cases.draftRuleSetId) as ScoringRuleSet;
    expect(published.status).toBe('Published');
    expect(approvalFor(published, seed.approvals)).toBeDefined();
    expect(draft.status).toBe('Draft');
    expect(approvalFor(draft, seed.approvals)).toBeUndefined();
    expect(publishBlockers(draft, seed.approvals, 'Platform Admin', seed.trackingPlan)).toEqual([
      `No approval record for revision ${draft.revision}. A CRM admin must approve it first.`,
    ]);
  });

  it('FR-3.3.05: the draft moves leads both ways, so the preview has something to say', () => {
    const draft = seed.ruleSets.find((r) => r.id === cases.draftRuleSetId) as ScoringRuleSet;
    const preview = previewRuleSet(draft, inputs);
    expect(preview.leads).toBe(leads.length);
    expect(preview.crossing).toBeGreaterThan(0);
    expect(preview.fallingBelow).toBeGreaterThan(0);
    expect(preview.threshold).toBe(MQL_SCORE_THRESHOLD);
  });

  it('FR-3.3.05: every lead has facts, and the published set covers every brand with leads', () => {
    expect(seed.leadFacts).toHaveLength(leads.length);
    const position = publishedPosition(seed.ruleSets, inputs);
    expect(position.leads).toBe(leads.length);
    expect(position.rows.every((r) => r.ruleSet.id === cases.publishedRuleSetId)).toBe(true);
  });

  it('does not change how M7.2 scores a lead', () => {
    const before = JSON.stringify(leads.map((l) => [l.id, l.score, l.mqlAt]));
    seed.ruleSets.forEach((set) => previewRuleSet(set, inputs));
    publishedPosition(seed.ruleSets, inputs);
    expect(JSON.stringify(getAutomationSeed(pack).leads.map((l) => [l.id, l.score, l.mqlAt]))).toBe(before);
  });
});

describe('M3.3 packs read in their own language', () => {
  it('uses a different tracking plan on each pack', () => {
    const plans = PACKS.map((pack) => getPersonasSeed(pack).trackingPlan.map((e) => e.name).join());
    expect(new Set(plans).size).toBe(PACKS.length);
  });
});

describe('SC-06 and SC-07 persona model', () => {
  it('lists the spec role types', () => {
    expect(PERSONA_ROLE_TYPES.B2B).toEqual(['Buyer', 'Champion', 'Technical evaluator', 'End user']);
    expect(PERSONA_ROLE_TYPES.B2C).toEqual(['Shopper', 'Household member', 'Subscriber']);
  });

  it('refuses a role type from the other business model', () => {
    const draft = { businessModel: 'B2B' as const, roleType: 'Shopper', ownerStakeholderId: 'STK-1' };
    expect(validateProfileDraft(draft).roleType).toBe('Choose a B2B role type.');
    expect(validateProfileDraft({ ...draft, roleType: 'Buyer' }).roleType).toBeUndefined();
    expect(validateProfileDraft({ ...draft, roleType: 'Buyer', ownerStakeholderId: '' }).ownerStakeholderId).toBeDefined();
  });

  it('rolls B2B up to the account, and B2C to the individual or household', () => {
    expect(behaviourUnit({ businessModel: 'B2B', roleType: 'Buyer' })).toBe('account');
    expect(behaviourUnit({ businessModel: 'B2C', roleType: 'Shopper' })).toBe('individual');
    expect(behaviourUnit({ businessModel: 'B2C', roleType: 'Household member' })).toBe('household');
  });

  it('shows only the brands in scope, so one brand cannot read another', () => {
    const profile = getBrandMarketSeed('default').personas[0];
    const [first, second] = profile.behaviour.map((b) => b.brandId);
    expect(brandsInScope(profile, {}, NO_UNITS).map((b) => b.brandId)).toEqual([first, second]);
    expect(brandsInScope(profile, { brandId: second }, NO_UNITS).map((b) => b.brandId)).toEqual([second]);
    expect(brandsInScope(profile, { brandId: 'BRD-NONE' }, NO_UNITS)).toEqual([]);
  });
});

describe('Roles', () => {
  it('maps marketing analyst to Campaign Manager', () => {
    expect(MARKETING_ANALYST_ROLE).toBe('Campaign Manager');
    expect(canEditEvents('Campaign Manager')).toBe(true);
    expect(canEditScoring('Campaign Manager')).toBe(true);
    expect(canEditEvents('Content Manager')).toBe(false);
    expect(canEditScoring('Platform Admin')).toBe(false);
  });

  it('maps CRM admin to the same list as M7.2', () => {
    expect(CRM_ADMIN_ROLES).toContain('Platform Admin');
    expect(canApproveScoring('Platform Admin')).toBe(true);
    expect(canApproveScoring('Campaign Manager')).toBe(false);
  });

  it('maps persona owner to the person named on the profile', () => {
    const profile = { ownerStakeholderId: 'STK-9' };
    expect(isPersonaOwner(profile, 'STK-9')).toBe(true);
    expect(isPersonaOwner(profile, 'STK-1')).toBe(false);
    expect(isPersonaOwner({ ownerStakeholderId: '' }, '')).toBe(false);
  });

  /* XC-020: the owner edits; the Platform Admin reads, and a left owner's persona moves on Roles & access. */
  it('lets the owner edit a profile, and nobody else, the admin included', () => {
    const profile = getBrandMarketSeed('default').personas[0];
    expect(canEditProfile(profile, profile.ownerStakeholderId, 'Content Manager')).toBe(true);
    expect(canEditProfile(profile, 'STK-OTHER', 'Platform Admin')).toBe(false);
    expect(canEditProfile(profile, 'STK-OTHER', 'CMO')).toBe(false);
  });
});

describe('FR-3.3.01 computed and typed fields', () => {
  const seed = getPersonasSeed('default');
  const market = getBrandMarketSeed('default');
  const profile = market.personas.find((p) => p.id === seed.cases.driftingPersonaId) as PersonaProfile;
  const behaviour = profile.behaviour[0];
  const ctx = { events: seed.events, series: seed.series, typed: seed.typed, plan: seed.trackingPlan };

  it('ignores a typed value left on a brand that has event data', () => {
    const typed = [{ id: 'T', personaId: profile.id, brandId: behaviour.brandId, values: { summary: 'Typed by hand' }, enteredByStakeholderId: 'S', enteredOn: '2026-01-01' }];
    const [summary] = behaviourFields(profile.id, behaviour, { ...ctx, typed });
    expect(summary.origin).toBe('Computed');
    expect(summary.value).not.toContain('Typed by hand');
  });

  it('refuses typing where event data exists', () => {
    expect(typedEntryBlockers(profile.id, behaviour.brandId, ctx)).toHaveLength(1);
    const noData = seed.cases.noDataPersonaId;
    expect(typedEntryBlockers(noData, 'BRD-001', ctx)).toEqual([]);
  });

  it('falls back to typed once no active definition feeds the brand', () => {
    const events = seed.events.map((e) => (e.personaId === profile.id ? { ...e, status: 'Draft' as const } : e));
    const typed = [{ id: 'T', personaId: profile.id, brandId: behaviour.brandId, values: { summary: 'Typed by hand' }, enteredByStakeholderId: 'S', enteredOn: '2026-01-01' }];
    const [summary] = behaviourFields(profile.id, behaviour, { ...ctx, events, typed });
    expect(summary).toMatchObject({ origin: 'Typed', value: 'Typed by hand', sourceEvents: [] });
  });

  it('reads the engagement rate from the brand it belongs to, with its own window', () => {
    const fields = behaviourFields(profile.id, behaviour, ctx);
    const engagement = fields.find((f) => f.id === 'engagement');
    expect(engagement?.value).toBe(`${behaviour.engagementTrend[behaviour.engagementTrend.length - 1].toFixed(1)}%`);
    expect(engagement?.sourceEvents).toEqual([ENGAGEMENT_EVENT]);
    expect(engagement?.window).toContain(`(${behaviour.engagementTrend.length} weeks)`);
  });

  it('lets the analyst or the owner type, and nobody else', () => {
    expect(canTypeBehaviour(profile, 'STK-OTHER', 'Campaign Manager')).toBe(true);
    expect(canTypeBehaviour(profile, profile.ownerStakeholderId, 'Content Manager')).toBe(true);
    expect(canTypeBehaviour(profile, 'STK-OTHER', 'Content Manager')).toBe(false);
  });

  it('exports one row per persona per brand, with chooser and scope respected', () => {
    const views = personaViews(market.personas, getPackDB('default').customerPersonas, {}, NO_UNITS, ctx, []);
    const all = personaExportRows(views, (id) => id, []);
    expect(all).toHaveLength(views.reduce((total, v) => total + v.brands.length, 0));
    expect(all[0]).toHaveProperty('Consent rate');
    expect(personaExportRows(views, (id) => id, ['consent'])[0]).not.toHaveProperty('Consent rate');
    const brandId = market.personas[0].behaviour[0].brandId;
    const scoped = personaViews(market.personas, getPackDB('default').customerPersonas, { brandId }, NO_UNITS, ctx, []);
    expect(personaExportRows(scoped, (id) => id, []).every((row) => row.Brand === brandId)).toBe(true);
  });

  it('filters and sorts the cards', () => {
    const views = personaViews(market.personas, getPackDB('default').customerPersonas, {}, NO_UNITS, ctx, []);
    const b2b = filterPersonaViews(views, { ...BLANK_PERSONA_VIEW, model: 'B2B' });
    expect(b2b.length).toBeGreaterThan(0);
    expect(b2b.every((v) => v.profile.businessModel === 'B2B')).toBe(true);
    const byConsent = filterPersonaViews(views, { ...BLANK_PERSONA_VIEW, sortKey: 'consent', descending: true });
    const rates = byConsent.map((v) => v.persona.consentedPct);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
  });

  it('gives every tile a unit, a period and a source label', () => {
    const tiles = personaTiles({
      personas: getPackDB('default').customerPersonas,
      alerts: 1,
      position: { rows: [], leads: 0, atOrAbove: 0 },
    });
    for (const tile of tiles) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.periodLabel).not.toBe('');
      expect(tile.sourceLabel).not.toBe('');
      expect(tile.definition).not.toBe('');
    }
    expect(tiles.find((t) => t.name === 'Drift alerts waiting')?.status).toBe('At risk');
  });
});

describe('FR-3.3.02 event definitions', () => {
  const plan = getPersonasSeed('default').trackingPlan;
  const planned = plan[1];
  const draft = { ...emptyEventDraft('PER-A'), name: planned.name, property: planned.properties[0] };

  it('accepts a planned event as active', () => {
    expect(Object.values(validateEventDraft(draft, plan, [])).filter(Boolean)).toEqual([]);
    expect(eventFromDraft({ ...draft, name: `  ${planned.name} ` }).name).toBe(planned.name);
  });

  it('refuses an event name that is not in the plan as active, and keeps it as a draft', () => {
    const missing = { ...draft, name: 'made_up_event' };
    expect(validateEventDraft(missing, plan, []).name).toMatch(/not in the tracking plan, so it cannot be saved as active/);
    expect(validateEventDraft({ ...missing, status: 'Draft' }, plan, []).name).toBeUndefined();
  });

  it('matches exactly, and points at the near miss', () => {
    const upper = planned.name.toUpperCase();
    expect(checkAgainstPlan({ name: upper, property: 'x' }, plan)).toMatchObject({ inPlan: false });
    expect(checkAgainstPlan({ name: upper, property: 'x' }, plan).warning).toContain(`Did you mean ${planned.name}?`);
  });

  it('refuses a property the event does not carry, when active', () => {
    const wrong = { ...draft, property: 'not_a_property' };
    expect(validateEventDraft(wrong, plan, []).property).toContain('does not carry');
    expect(validateEventDraft({ ...wrong, status: 'Draft' }, plan, []).property).toBeUndefined();
    expect(activationBlockers({ name: planned.name, property: 'not_a_property' }, plan)).toHaveLength(1);
  });

  it('needs a name, a property and a sensible threshold', () => {
    const errors = validateEventDraft({ ...draft, name: ' ', property: '', threshold: '0' }, plan, []);
    expect(errors.name).toBe('Enter the event name.');
    expect(errors.property).toBe('Enter the property.');
    expect(errors.threshold).toBeDefined();
    expect(validateEventDraft({ ...draft, threshold: '101' }, plan, []).threshold).toBeDefined();
    expect(validateEventDraft({ ...draft, threshold: 'many' }, plan, []).threshold).toBeDefined();
  });

  it('refuses a repeat on the same persona, but not on the record being edited', () => {
    const existing = definition({ id: 'EVD-1', name: planned.name, property: planned.properties[0] });
    expect(validateEventDraft(draft, plan, [existing]).property).toContain('already has');
    expect(validateEventDraft(draft, plan, [existing], 'EVD-1').property).toBeUndefined();
    expect(validateEventDraft({ ...draft, personaId: 'PER-B' }, plan, [existing]).property).toBeUndefined();
  });
});

describe('FR-3.3.03 behaviour timeline', () => {
  const rows = [
    series(Array.from({ length: 26 }, (_, i) => i + 1), { id: 'A' }),
    series(Array.from({ length: 26 }, () => 10), { id: 'B', eventName: 'event_b' }),
  ];

  it.each(TIMELINE_PERIODS.map((p) => [p.id, p.weeks] as const))(
    'the line and the totals agree on %s',
    (periodId, weeks) => {
      const timeline = behaviourTimeline(rows, periodId as TimelinePeriodId);
      expect(timeline.points).toHaveLength(weeks);
      expect(timeline.totals.current).toBe(timeline.points.reduce((t, p) => t + p.current, 0));
      expect(timeline.totals.previous).toBe(timeline.points.reduce((t, p) => t + (p.previous ?? 0), 0));
      expect(timeline.totals.byEvent.reduce((t, e) => t + e.current, 0)).toBe(timeline.totals.current);
      expect(timeline.totals.weeklyAverage).toBe(timeline.totals.current / weeks);
    },
  );

  it('switching the period changes both the line and the totals', () => {
    const short = behaviourTimeline(rows, '4w');
    const long = behaviourTimeline(rows, '8w');
    expect(short.points).not.toEqual(long.points);
    expect(short.totals.current).not.toBe(long.totals.current);
    expect(short.window).not.toBe(long.window);
  });

  it('overlays the same position in the period before', () => {
    const timeline = behaviourTimeline(rows, '4w');
    /* The last week is 26 + 10, and four weeks earlier is 22 + 10. */
    expect(timeline.points[3]).toMatchObject({ current: 36, previous: 32 });
    expect(timeline.totals.changePct).toBeCloseTo(((138 - 122) / 122) * 100);
  });

  it('says so when there is not enough history for an overlay', () => {
    const partial = behaviourTimeline([series([1, 2, 3, 4, 5])], '4w');
    expect(partial.points.map((p) => p.previous)).toEqual([null, null, null, 1]);
    expect(partial.totals.previous).toBeNull();
    const shorter = behaviourTimeline([series([1, 2, 3])], '4w');
    expect(shorter.points).toHaveLength(3);
    expect(shorter.totals.previous).toBeNull();
    expect(shorter.totals.changePct).toBeNull();
    expect(shorter.previousWindow).toBe('Not enough history');
  });

  it('handles an empty selection', () => {
    const timeline = behaviourTimeline([], '4w');
    expect(timeline.points).toEqual([]);
    expect(timeline.totals.current).toBe(0);
  });

  it('labels simulated weeks', () => {
    const timeline = behaviourTimeline([series([1, 2, 3, 4, 5, 6, 7, 8, 9], { simulatedWeeks: 2 })], '4w');
    expect(timeline.points.map((p) => p.simulated)).toEqual([false, false, true, true]);
    expect(timeline.window).toContain('2 simulated');
  });

  it('adds the previous period to the tiles only when the overlay is on', () => {
    const timeline = behaviourTimeline(rows, '4w');
    expect(timelineTiles(timeline, 'account', false, DEMO_NOW_ISO)).toHaveLength(2);
    const tiles = timelineTiles(timeline, 'account', true, DEMO_NOW_ISO);
    expect(tiles).toHaveLength(4);
    expect(tiles[0].valueText).toBe(fmtCount(timeline.totals.current));
    expect(tiles[0].unitLabel).toBe('per account');
    expect(tiles[2].periodLabel).toBe(timeline.previousWindow);
  });
});

describe('FR-3.3.04 drift', () => {
  const owner = 'STK-OWNER';
  const events = [definition()];
  const profile = { ownerStakeholderId: owner };
  const answer = (id: string, action: DriftDecision['action'] = 'Acknowledged'): DriftDecision => ({
    id: `D-${id}`,
    ...driftDecision({ id, personaId: 'PER-A', brandId: 'BRD-A', eventName: 'event_a' }, action, owner),
  });
  const run = (weekly: number[], decisions: DriftDecision[] = []) =>
    driftCases({ events, series: [series(weekly)], decisions });

  it('counts the baseline from the start of the series, so a new week cannot move it', () => {
    expect(baselineOf(flat(50, 50))).toBe(100);
    expect(baselineOf(flat(50, 50, 50, 50))).toBe(100);
  });

  it('does not alert on one week beyond the threshold', () => {
    expect(crossingsOf(flat(60), 25)[0]).toMatchObject({ weeksBeyond: 1, fired: false, ongoing: true });
    expect(openAlerts(run(flat(60)))).toEqual([]);
  });

  it('alerts on two consecutive weeks', () => {
    expect(openAlerts(run(flat(60, 60)))).toHaveLength(1);
  });

  it('does not alert on two weeks that are not consecutive', () => {
    expect(openAlerts(run(flat(60, 100, 60)))).toEqual([]);
  });

  it('treats exactly on the threshold as inside it', () => {
    expect(crossingsOf(flat(75, 75), 25)).toEqual([]);
    expect(crossingsOf(flat(125, 125), 25)).toEqual([]);
    expect(openAlerts(run(flat(74, 74)))).toHaveLength(1);
  });

  it('works in both directions, and a flip is a new crossing', () => {
    expect(crossingsOf(flat(130, 130), 25)[0].direction).toBe('up');
    const flipped = crossingsOf(flat(60, 60, 140, 140), 25);
    expect(flipped.map((c) => c.direction)).toEqual(['down', 'up']);
  });

  it('dropped one-week blips are not listed once they end', () => {
    expect(run(flat(60, 100))).toEqual([]);
  });

  it('holds no opinion on a series with no baseline', () => {
    expect(crossingsOf(flat(), 25)).toEqual([]);
    expect(crossingsOf(Array.from({ length: 14 }, () => 0), 25)).toEqual([]);
  });

  it('an acknowledged alert stays quiet while the run lasts', () => {
    const [kase] = run(flat(60, 60));
    const decisions = [answer(kase.id)];
    expect(openAlerts(run(flat(60, 60, 60), decisions))).toEqual([]);
    expect(openAlerts(run(flat(60, 60, 60, 60, 60), decisions))).toEqual([]);
    expect(run(flat(60, 60, 60), decisions)[0]).toMatchObject({ id: kase.id, state: 'Acknowledged', weeksBeyond: 3 });
  });

  it('an acknowledged alert stays quiet after the metric recovers', () => {
    const [kase] = run(flat(60, 60));
    expect(openAlerts(run(flat(60, 60, 100, 100), [answer(kase.id)]))).toEqual([]);
  });

  it('re-fires only when the threshold is crossed again, for two weeks', () => {
    const [kase] = run(flat(60, 60));
    const decisions = [answer(kase.id)];
    /* Back inside, then one week out: a new crossing, but not an alert yet. */
    expect(openAlerts(run(flat(60, 60, 100, 60), decisions))).toEqual([]);
    /* A second week out: the same metric alerts again, on a new crossing. */
    const fired = openAlerts(run(flat(60, 60, 100, 60, 60), decisions));
    expect(fired).toHaveLength(1);
    expect(fired[0].id).not.toBe(kase.id);
    expect(fired[0].id).toBe(crossingKey('SER-A', DRIFT_BASELINE_WEEKS + 3));
  });

  it('a review holds the alert in the same way', () => {
    const [kase] = run(flat(60, 60));
    const decisions = [answer(kase.id, 'Review opened')];
    expect(run(flat(60, 60, 60), decisions)[0].state).toBe('In review');
    expect(openAlerts(run(flat(60, 60, 60), decisions))).toEqual([]);
    const closed = [{ ...decisions[0], outcome: 'Definition still holds' as const, closedAt: DEMO_NOW_ISO }];
    expect(run(flat(60, 60), closed)[0].state).toBe('Review closed');
    expect(openAlerts(run(flat(60, 60, 100, 60, 60), closed))).toHaveLength(1);
  });

  it('an unanswered crossing gives way to a newer one, so a card has one alert per metric', () => {
    const cases = run(flat(60, 60, 100, 60, 60));
    expect(cases.map((c) => c.state)).toEqual(['Superseded', 'Open']);
    expect(openAlerts(cases)).toHaveLength(1);
  });

  it('an unanswered alert stays open after the metric recovers', () => {
    const [kase] = run(flat(60, 60, 100));
    expect(kase).toMatchObject({ state: 'Open', ongoing: false });
  });

  it('measures drift per persona per brand', () => {
    const cases = driftCases({
      events,
      series: [series(flat(60, 60)), series(flat(100, 100), { id: 'SER-B', brandId: 'BRD-B' })],
      decisions: [],
    });
    expect(openAlerts(cases, 'PER-A', 'BRD-A')).toHaveLength(1);
    expect(openAlerts(cases, 'PER-A', 'BRD-B')).toEqual([]);
  });

  it('an answer on one brand says nothing about the other', () => {
    const rows = [series(flat(60, 60)), series(flat(60, 60), { id: 'SER-B', brandId: 'BRD-B' })];
    const first = driftCases({ events, series: rows, decisions: [] });
    const cases = driftCases({ events, series: rows, decisions: [answer(first[0].id)] });
    expect(openAlerts(cases).map((c) => c.brandId)).toEqual(['BRD-B']);
  });

  it('reads the threshold from the event definition, and only active events drift', () => {
    expect(openAlerts(driftCases({ events: [definition({ threshold: 50 })], series: [series(flat(60, 60))], decisions: [] }))).toEqual([]);
    expect(driftCases({ events: [definition({ status: 'Draft' })], series: [series(flat(60, 60))], decisions: [] })).toEqual([]);
  });

  it('names the metric, the change and a suggested action', () => {
    const [kase] = run(flat(60, 60));
    expect(kase).toMatchObject({ eventName: 'event_a', changePct: -40, thresholdPct: 25 });
    expect(suggestedAction(kase, 'Metric', 'Persona', 'Brand')).toContain('fallen');
    expect(suggestedAction({ direction: 'up' }, 'Metric', 'Persona', 'Brand')).toContain('risen');
  });

  it('only the owner can answer, and only while the alert is open', () => {
    const [kase] = run(flat(60, 60));
    expect(driftActionBlockers(kase, profile, owner)).toEqual([]);
    expect(driftActionBlockers(kase, profile, 'STK-OTHER')).toEqual(['Only the persona owner can answer this alert.']);
    expect(driftActionBlockers({ state: 'Acknowledged' }, profile, owner)).toEqual(['This alert is not waiting on an answer.']);
  });

  it('only the owner can close a review, with an outcome', () => {
    const review = answer('X', 'Review opened');
    expect(closeReviewBlockers(review, profile, owner, 'Definition still holds')).toEqual([]);
    expect(closeReviewBlockers(review, profile, 'STK-OTHER', 'Definition still holds')).toHaveLength(1);
    expect(closeReviewBlockers(review, profile, owner, '')).toEqual(['Choose an outcome.']);
    expect(closeReviewBlockers(answer('Y'), profile, owner, 'Definition still holds')).toHaveLength(1);
  });

  it('simulates a week on the target, keeping the other series aligned and on baseline', () => {
    const rows = [series(flat(100, 100)), series(flat(100, 100), { id: 'SER-B', eventName: 'event_b' })];
    const patches = simulateWeek(rows, 'SER-A', 'beyond', 25);
    expect(patches.map((p) => p.patch.weekly.length)).toEqual([15, 15]);
    expect(patches[0].patch.weekly[14]).toBe(65);
    expect(patches[1].patch.weekly[14]).toBe(100);
    expect(patches.every((p) => p.patch.simulatedWeeks === 1)).toBe(true);
    expect(simulateWeek(rows, 'SER-A', 'within', 25)[0].patch.weekly[14]).toBe(100);
    expect(simulateWeek(rows, 'SER-A', 'beyond', 25, 'up')[0].patch.weekly[14]).toBe(135);
    /* A fall past zero cannot be drawn, so a very wide threshold moves up. */
    expect(simulateWeek(rows, 'SER-A', 'beyond', 95)[0].patch.weekly[14]).toBe(205);
  });
});

describe('FR-3.3.05 lead scoring', () => {
  const seed = getPersonasSeed('default');
  const plan = seed.trackingPlan;
  const eventName = plan[1].name;
  const rules: Pick<ScoringRuleSet, 'brandId' | 'behaviourRules' | 'profileRules' | 'scoreCap' | 'halfLifeDays'> = {
    brandId: '',
    behaviourRules: [{ eventName, points: 40 }],
    profileRules: [{ attribute: 'Role type', value: 'Buyer', points: 20 }],
    scoreCap: 100,
    halfLifeDays: 30,
  };
  const ago = (days: number): string => new Date(DEMO_NOW_MS - days * DAY_MS).toISOString();
  const facts = (activity: LeadFacts['activity'] = []): LeadFacts => ({
    id: 'L1',
    personaId: 'P1',
    sizeBand: 'Large',
    accountTier: 'Tier 1',
    activity,
  });
  const lead = (patch: Partial<Lead> = {}): Lead => ({
    id: 'L1', individualId: '', relationshipId: '', accountId: '', brandId: 'BRD-A', businessUnitId: '', regionId: '',
    productId: '', territory: '', score: 50, source: '', mqlAt: null, routedAt: null, respondedAt: null,
    responseSource: '', ruleId: '', ownerStakeholderId: '', ...patch,
  });
  const set = (patch: Partial<ScoringRuleSet> = {}): ScoringRuleSet => ({
    ...seed.ruleSets[1],
    id: 'RS',
    status: 'Draft',
    revision: 2,
    ...patch,
  });
  const approval = (patch: Partial<ScoringApproval> = {}): ScoringApproval => ({
    id: 'A',
    ...approvalRecord(set(), 'Approved', 'STK-ADMIN', 'Platform Admin', '', { leads: 0, atOrAbove: 0, crossing: 0, fallingBelow: 0 }),
    ...patch,
  });

  it('adds behaviour and profile points', () => {
    expect(scoreLead(facts([{ eventName, at: ago(0) }]), 'Buyer', rules).score).toBe(60);
    expect(scoreLead(facts([{ eventName, at: ago(0) }]), 'End user', rules).score).toBe(40);
    expect(scoreLead(facts([{ eventName: 'unscored', at: ago(0) }]), 'End user', rules).score).toBe(0);
  });

  it('reads company size and account tier', () => {
    const profileRules = [
      { attribute: 'Company size' as const, value: 'Large', points: 7 },
      { attribute: 'Account tier' as const, value: 'Tier 1', points: 5 },
      { attribute: 'Account tier' as const, value: 'Tier 2', points: 100 },
    ];
    expect(scoreLead(facts(), '', { ...rules, profileRules }).score).toBe(12);
  });

  it('halves behaviour points at the half-life and leaves profile points alone', () => {
    expect(decayFactor(0, 30)).toBe(1);
    expect(decayFactor(30, 30)).toBeCloseTo(0.5);
    expect(decayFactor(60, 30)).toBeCloseTo(0.25);
    const old = scoreLead(facts([{ eventName, at: ago(30) }]), 'Buyer', rules);
    expect(old.behaviour).toBeCloseTo(20);
    expect(old.profile).toBe(20);
    expect(old.score).toBe(40);
  });

  it('holds the score at the cap, after decay', () => {
    const many = Array.from({ length: 10 }, () => ({ eventName, at: ago(0) }));
    const score = scoreLead(facts(many), 'Buyer', { ...rules, scoreCap: 80 });
    expect(score).toMatchObject({ score: 80, capped: true });
    expect(scoreLead(facts([{ eventName, at: ago(0) }]), 'Buyer', { ...rules, scoreCap: 80 }).capped).toBe(false);
  });

  it('never scores below zero', () => {
    expect(scoreLead(facts([{ eventName, at: ago(0) }]), '', { ...rules, behaviourRules: [{ eventName, points: -50 }] }).score).toBe(0);
  });

  it('counts leads that would cross, stay and fall', () => {
    const inputs = {
      leads: [lead({ id: 'L1', score: 50 }), lead({ id: 'L2', score: 70 }), lead({ id: 'L3', score: 70 }), lead({ id: 'L4', score: 10 })],
      facts: [
        { ...facts([{ eventName, at: ago(0) }]), id: 'L1' },
        { ...facts([{ eventName, at: ago(0) }]), id: 'L2' },
        { ...facts(), id: 'L3' },
        { ...facts(), id: 'L4' },
      ],
      profiles: [{ id: 'P1', roleType: 'Buyer' as const }],
    };
    const preview = previewRuleSet(rules, inputs);
    expect(preview).toMatchObject({ leads: 4, atOrAboveNow: 2, atOrAbove: 2, crossing: 1, fallingBelow: 1, threshold: MQL_SCORE_THRESHOLD });
    expect(preview.rows.map((r) => r.move)).toEqual(['Crosses', 'Stays above', 'Falls below', 'Stays below']);
  });

  it('counts a lead exactly at the threshold as crossed', () => {
    const inputs = {
      leads: [lead({ score: MQL_SCORE_THRESHOLD - 1 })],
      facts: [facts([{ eventName, at: ago(0) }])],
      profiles: [{ id: 'P1', roleType: 'Buyer' as const }],
    };
    expect(scoreLead(inputs.facts[0], 'Buyer', rules).score).toBe(MQL_SCORE_THRESHOLD);
    expect(previewRuleSet(rules, inputs).crossing).toBe(1);
  });

  it('previews only the brand a brand-level rule set covers', () => {
    const inputs = { leads: [lead({ id: 'L1', brandId: 'BRD-A' }), lead({ id: 'L2', brandId: 'BRD-B' })], facts: [], profiles: [] };
    expect(previewRuleSet({ ...rules, brandId: 'BRD-B' }, inputs).leads).toBe(1);
    expect(previewRuleSet(rules, inputs).leads).toBe(2);
  });

  it('validates the rule set', () => {
    const good = { ...emptyRuleSetDraft(), name: 'Rules', behaviourRules: [{ eventName, points: '10' }] };
    expect(Object.values(validateRuleSetDraft(good, plan)).filter(Boolean)).toEqual([]);
    expect(validateRuleSetDraft({ ...good, name: '' }, plan).name).toBeDefined();
    expect(validateRuleSetDraft({ ...good, behaviourRules: [] }, plan).behaviour).toBeDefined();
    expect(validateRuleSetDraft({ ...good, profileRules: [] }, plan).profile).toBeDefined();
    expect(validateRuleSetDraft({ ...good, behaviourRules: [{ eventName: 'nope', points: '10' }] }, plan)['behaviour-0']).toContain('tracking plan');
    expect(validateRuleSetDraft({ ...good, behaviourRules: [{ eventName, points: '0' }] }, plan)['behaviour-0']).toBeDefined();
    expect(validateRuleSetDraft({ ...good, behaviourRules: [{ eventName, points: '1' }, { eventName, points: '2' }] }, plan)['behaviour-1']).toContain('already');
    expect(validateRuleSetDraft({ ...good, halfLifeDays: '0' }, plan).halfLifeDays).toBeDefined();
    expect(validateRuleSetDraft({ ...good, scoreCap: '101' }, plan).scoreCap).toBeDefined();
  });

  it('refuses a score cap that would stop any lead reaching MQL', () => {
    const good = { ...emptyRuleSetDraft(), name: 'Rules', behaviourRules: [{ eventName, points: '10' }] };
    expect(validateRuleSetDraft({ ...good, scoreCap: String(MQL_SCORE_THRESHOLD - 1) }, plan).scoreCap).toBeDefined();
    expect(validateRuleSetDraft({ ...good, scoreCap: String(MQL_SCORE_THRESHOLD) }, plan).scoreCap).toBeUndefined();
  });

  it('cannot publish with no approval record', () => {
    expect(publishBlockers(set(), [], 'Platform Admin', plan)).toEqual([
      'No approval record for revision 2. A CRM admin must approve it first.',
    ]);
  });

  it('can publish with one, for a CRM admin only', () => {
    expect(publishBlockers(set(), [approval()], 'Platform Admin', plan)).toEqual([]);
    expect(publishBlockers(set(), [approval()], 'Campaign Manager', plan)).toEqual(['Only a CRM admin can publish a rule set.']);
  });

  it('a rejection is not an approval', () => {
    expect(publishBlockers(set(), [approval({ decision: 'Rejected' })], 'Platform Admin', plan)).toHaveLength(1);
  });

  it('an approval for another revision or another set does not count', () => {
    expect(approvalFor(set(), [approval({ revision: 1 })])).toBeUndefined();
    expect(approvalFor(set(), [approval({ ruleSetId: 'OTHER' })])).toBeUndefined();
  });

  it('an approval by someone who is not a CRM admin does not count', () => {
    expect(approvalFor(set(), [approval({ approverRole: 'Campaign Manager' })])).toBeUndefined();
  });

  it('an edit after approval is a new revision back at draft, so the approval stops counting', () => {
    const approved = set({ status: 'Approved' });
    const records = [approval()];
    expect(publishBlockers(approved, records, 'Platform Admin', plan)).toEqual([]);
    const edited = { ...approved, ...editPatch(approved, draftFromRuleSet(approved)) } as ScoringRuleSet;
    expect(edited).toMatchObject({ status: 'Draft', revision: 3 });
    expect(publishBlockers(edited, records, 'Platform Admin', plan)).toHaveLength(1);
  });

  it('a rule that drifted away from the tracking plan blocks publishing', () => {
    const broken = set({ behaviourRules: [{ eventName: 'gone', points: 5 }] });
    expect(publishBlockers(broken, [approval()], 'Platform Admin', plan)[0]).toContain('tracking plan');
  });

  it('a published set cannot publish again', () => {
    expect(publishBlockers(set({ status: 'Published' }), [approval()], 'Platform Admin', plan)).toEqual(['This rule set has already been published.']);
  });

  it('only an analyst sends a draft, and only a CRM admin decides', () => {
    expect(submitBlockers(set(), 'Campaign Manager', plan)).toEqual([]);
    expect(submitBlockers(set(), 'Platform Admin', plan)).toHaveLength(1);
    expect(submitBlockers(set({ status: 'Approved' }), 'Campaign Manager', plan)).toHaveLength(1);
    expect(approvalBlockers(set({ status: 'Awaiting approval' }), 'Platform Admin')).toEqual([]);
    expect(approvalBlockers(set({ status: 'Awaiting approval' }), 'Campaign Manager')).toHaveLength(1);
    expect(approvalBlockers(set(), 'Platform Admin')).toEqual(['This rule set has not been sent for approval.']);
  });

  it('publishing replaces what covered the same brands, and a brand set wins over a shared one', () => {
    const shared = set({ id: 'S', status: 'Published', brandId: '' });
    const brand = set({ id: 'B', status: 'Published', brandId: 'BRD-A' });
    const next = set({ id: 'N', brandId: '' });
    expect(replacedBy(next, [shared, brand, next]).map((r) => r.id)).toEqual(['S']);
    expect(ruleSetApplying([shared, brand], 'BRD-A')?.id).toBe('B');
    expect(ruleSetApplying([shared, brand], 'BRD-Z')?.id).toBe('S');
    expect(ruleSetApplying([set()], 'BRD-A')).toBeUndefined();
    expect(publishPatch('STK-ADMIN', DEMO_NOW_ISO)).toEqual({ status: 'Published', publishedAt: DEMO_NOW_ISO, publishedByStakeholderId: 'STK-ADMIN' });
  });
});

/* A long flow on a full page can pass the default timeout on a busy machine. */
describe('M3.3 through the mounted page', { timeout: 60_000 }, () => {
  const seed = getPersonasSeed();
  const market = getBrandMarketSeed();
  const db = getPackDB('default');
  const { cases } = seed;
  const ownerRole = db.stakeholders.find((s) => s.id === market.personas[0].ownerStakeholderId)?.role as AppRole;

  const view = {} as {
    ruleSets: ScoringRuleSet[];
    approvals: ScoringApproval[];
    events: EventDefinition[];
    decisions: DriftDecision[];
    profiles: PersonaProfile[];
    typed: { personaId: string; brandId: string; values: Record<string, string> }[];
    setRole: (role: AppRole) => void;
  };

  function Probe() {
    view.ruleSets = useCollection<ScoringRuleSet>(PERSONA_COLLECTIONS.ruleSets, seed.ruleSets).records;
    view.approvals = useCollection<ScoringApproval>(PERSONA_COLLECTIONS.approvals, seed.approvals).records;
    view.events = useCollection<EventDefinition>(PERSONA_COLLECTIONS.events, seed.events).records;
    view.decisions = useCollection<DriftDecision>(PERSONA_COLLECTIONS.decisions, seed.decisions).records;
    view.profiles = useCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas).records;
    view.typed = useCollection(PERSONA_COLLECTIONS.typed, seed.typed).records as typeof view.typed;
    view.setRole = useRole().setRole;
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
              h(TooltipProvider, null, h(ScopeTo, { scope, children: h(PersonasPage) }), h(Probe)),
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
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const card = (id: string) =>
    screen.getAllByTestId('persona-card').find((c) => c.getAttribute('data-persona-id') === id) as HTMLElement;
  const brandBlock = (personaId: string, brandId: string) =>
    within(card(personaId))
      .getAllByTestId('brand-behaviour')
      .find((b) => b.getAttribute('data-brand-id') === brandId) as HTMLElement;
  const tile = (name: string) =>
    screen.getAllByTestId('governed-tile').find((t) => within(t).queryByText(name)) as HTMLElement;
  const ruleSet = (id: string) => view.ruleSets.find((r) => r.id === id) as ScoringRuleSet;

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

  describe('page shell', () => {
    it('shows the active scope in the header, and links to the existing persona tab', () => {
      mount('/personas', 'CMO', { brandId: cases.driftingBrandId });
      expect(screen.getByText(new RegExp(`^Scope: ${db.brands.find((b) => b.id === cases.driftingBrandId)?.name}`))).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open customer personas' })).toHaveAttribute('href', '/audiences');
    });

    it('shows governed tiles with a unit, a period and a source', () => {
      mount('/personas');
      const tiles = within(screen.getByTestId('persona-tiles')).getAllByTestId('governed-tile');
      expect(tiles).toHaveLength(4);
      for (const item of tiles) {
        expect(item).toHaveTextContent(/per (individual|persona per brand)/);
        expect(within(item).getByText(/Source:/).parentElement).toHaveTextContent('Seeded data and simulated weeks');
      }
      expect(tile('Drift alerts waiting')).toHaveTextContent('1');
    });
  });

  describe('FR-3.3.01 and SC-06 persona card', () => {
    const persona = db.customerPersonas.find((p) => p.id === cases.driftingPersonaId);

    it('shows every field the spec lists', async () => {
      mount('/personas');
      const target = card(cases.driftingPersonaId);
      expect(within(target).getByRole('heading', { name: persona?.name })).toBeInTheDocument();
      expect(within(target).getByTestId('persona-description')).toHaveTextContent(persona?.demographics as string);
      expect(within(target).getByTestId('persona-consent')).toHaveTextContent(`${persona?.consentedPct.toFixed(1)}%`);
      expect(within(target).getByTestId('persona-readiness')).toHaveTextContent(`${persona?.dataReadiness.toFixed(1)}%`);
      expect(within(target).getByTestId('persona-confidence')).toHaveTextContent(`${((persona?.confidence ?? 0) * 100).toFixed(1)}%`);
      expect(within(target).getByTestId('persona-version')).toHaveTextContent(`v${persona?.version}`);
      expect(within(target).getByTestId('persona-refresh')).toHaveTextContent('2026');
      expect(within(target).getAllByTestId('behaviour-summary')[0]).toHaveTextContent(/key events a week/);
    });

    it('shows the source event and time window of a computed field on hover', async () => {
      mount('/personas');
      const block = brandBlock(cases.driftingPersonaId, cases.driftingBrandId);
      fireEvent.focus(within(block).getByRole('button', { name: 'Most frequent event source' }));
      const hover = await screen.findByTestId('field-source');
      expect(hover).toHaveTextContent(/Source event: \w+/);
      expect(hover).toHaveTextContent(/Time window: \w+ \d+, 2026 to Aug 9, 2026 \(4 weeks\)/);
    });

    it('shows a persona shared by two brands with separate figures, side by side', () => {
      mount('/personas');
      const blocks = within(card(cases.driftingPersonaId)).getAllByTestId('brand-behaviour');
      expect(blocks).toHaveLength(2);
      const figure = (block: HTMLElement) =>
        within(block).getAllByTestId('behaviour-field').find((f) => f.getAttribute('data-field-id') === 'engagement')?.textContent;
      expect(figure(blocks[0])).not.toEqual(figure(blocks[1]));
      expect(blocks[0].parentElement?.className).toContain('lg:grid-cols-2');
      for (const brandId of [cases.driftingBrandId, cases.quietBrandId]) {
        const name = db.brands.find((b) => b.id === brandId)?.name as string;
        expect(within(brandBlock(cases.driftingPersonaId, brandId)).getByRole('heading', { name })).toBeInTheDocument();
      }
    });

    it('shows only the scoped brand, and hides a persona the brand does not use', () => {
      mount('/personas', 'CMO', { brandId: cases.quietBrandId });
      const blocks = within(card(cases.driftingPersonaId)).getAllByTestId('brand-behaviour');
      expect(blocks.map((b) => b.getAttribute('data-brand-id'))).toEqual([cases.quietBrandId]);
      const unused = market.personas.find((p) => !p.behaviour.some((b) => b.brandId === cases.quietBrandId)) as PersonaProfile;
      expect(card(unused.id)).toBeUndefined();
      expect(screen.queryByTestId('drift-alert')).not.toBeInTheDocument();
    });

    it('offers typing only where a brand has no event data, and saves it', () => {
      holdEveryBrand('Campaign Manager');
      mount('/personas', 'Campaign Manager');
      expect(within(card(cases.driftingPersonaId)).queryByRole('button', { name: 'Type behaviour' })).not.toBeInTheDocument();
      const profile = market.personas.find((p) => p.id === cases.noDataPersonaId) as PersonaProfile;
      const untyped = profile.behaviour[1].brandId;
      const block = brandBlock(profile.id, untyped);
      expect(block).toHaveTextContent('No event data on this brand yet');
      fireEvent.click(within(block).getByRole('button', { name: 'Type behaviour' }));
      type('Behaviour summary', 'Reads the short version only.');
      click('Save behaviour');
      expect(within(brandBlock(profile.id, untyped)).getByTestId('behaviour-summary')).toHaveTextContent('Reads the short version only.');
      expect(view.typed.find((t) => t.brandId === untyped && t.personaId === profile.id)?.values.summary).toBe('Reads the short version only.');
    });

    it('does not offer typing to someone who may not type', () => {
      mount('/personas', 'Content Manager');
      expect(screen.queryByRole('button', { name: 'Type behaviour' })).not.toBeInTheDocument();
    });

    it('writes the role type to the shared profile, and only a role of the business model', () => {
      mount('/personas', ownerRole);
      const profile = market.personas.find((p) => p.businessModel === 'B2C') as PersonaProfile;
      click(`Edit profile of ${db.customerPersonas.find((p) => p.id === profile.id)?.name}`);
      pick('Business model', 'B2B');
      click('Save profile');
      expect(screen.getAllByText('Choose a B2B role type.').length).toBeGreaterThan(0);
      expect(view.profiles.find((p) => p.id === profile.id)?.businessModel).toBe('B2C');
      pick('Role type', 'Champion');
      click('Save profile');
      expect(view.profiles.find((p) => p.id === profile.id)).toMatchObject({ businessModel: 'B2B', roleType: 'Champion' });
    });

    it('filters, sorts, chooses fields and exports what is on screen', () => {
      mount('/personas');
      fireEvent.click(screen.getByLabelText('Only with alerts'));
      expect(screen.getAllByTestId('persona-card').map((c) => c.getAttribute('data-persona-id'))).toEqual([cases.driftingPersonaId]);
      click(/Export CSV/);
      const [filename, rows] = exportCsv.mock.calls[0];
      expect(filename).toBe('personas.csv');
      expect(rows).toHaveLength(2);
      expect(rows[0].Persona).toBe(persona?.name);
    });

    it('explains an empty list, with one way out', () => {
      mount('/personas', 'CMO', { brandId: 'BRD-NONE' });
      expect(screen.getByText('No persona is measured on a brand in this scope.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Show all brands' })).toBeInTheDocument();
    });
  });

  describe('FR-3.3.02 event definitions', () => {
    const planned = seed.trackingPlan.find((e) => e.applies === 'B2C') as (typeof seed.trackingPlan)[number];

    it('shows the seeded undefined event with a warning, and Activate does nothing', () => {
      mount('/personas?tab=events', 'Campaign Manager');
      const target = row('personas-events', cases.undefinedEventId);
      expect(within(target).getByTestId('plan-warning')).toHaveTextContent('is not in the tracking plan');
      const activate = within(target).getByRole('button', { name: 'Activate' });
      expect(activate).toBeDisabled();
      fireEvent.click(activate);
      expect(view.events.find((e) => e.id === cases.undefinedEventId)?.status).toBe('Draft');
    });

    it('will not save an undefined event as active, shows why, and keeps what was typed', () => {
      mount('/personas?tab=events', 'Campaign Manager');
      const before = view.events.length;
      click('New event');
      type('Event name', 'made_up_event');
      type('Property', 'value');
      expect(within(screen.getByRole('dialog')).getByTestId('plan-warning')).toHaveTextContent('made_up_event is not in the tracking plan.');
      click('Save event');
      expect(view.events).toHaveLength(before);
      const messages = screen.getAllByText(/made_up_event is not in the tracking plan, so it cannot be saved as active/);
      expect(messages).toHaveLength(2);
      expect(within(screen.getByRole('alert')).getByText(/cannot be saved as active/)).toBeInTheDocument();
      expect(screen.getByLabelText('Event name')).toHaveValue('made_up_event');
      expect(screen.getByLabelText('Property')).toHaveValue('value');
    });

    it('lets the same undefined event be saved as a draft, still warned', () => {
      mount('/personas?tab=events', 'Campaign Manager');
      const before = view.events.length;
      click('New event');
      type('Event name', 'made_up_event');
      type('Property', 'value');
      pick('Status', 'Draft');
      click('Save event');
      expect(view.events).toHaveLength(before + 1);
      expect(view.events[0]).toMatchObject({ name: 'made_up_event', status: 'Draft' });
      expect(within(row('personas-events', view.events[0].id)).getByTestId('plan-warning')).toBeInTheDocument();
    });

    it('saves a planned event as active', () => {
      holdEveryBrand('Campaign Manager');
      mount('/personas?tab=events', 'Campaign Manager');
      click('New event');
      pick('Persona', db.customerPersonas.find((p) => p.id === market.personas[1].id)?.name as string);
      type('Event name', planned.name);
      type('Property', planned.properties[1]);
      click('Save event');
      expect(view.events[0]).toMatchObject({ name: planned.name, status: 'Active', threshold: 25 });
    });

    it('will not let an edit take an active event out of the plan', () => {
      mount('/personas?tab=events', 'Campaign Manager');
      const target = seed.events[0];
      fireEvent.click(within(row('personas-events', target.id)).getByRole('button', { name: `Edit ${target.name}` }));
      type('Event name', 'renamed_event');
      click('Save event');
      expect(view.events.find((e) => e.id === target.id)?.name).toBe(target.name);
    });

    it('is read-only for anyone but the analyst', () => {
      mount('/personas?tab=events', 'CMO');
      expect(screen.queryByRole('button', { name: 'New event' })).not.toBeInTheDocument();
      expect(screen.getByText('Read only. A marketing analyst edits events.')).toBeInTheDocument();
      expect(within(row('personas-events', cases.undefinedEventId)).queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
    });

    it('lists the tracking plan, and exports the list on screen', () => {
      mount('/personas?tab=events', 'CMO');
      expect(screen.getAllByTestId('personas-plan-row')).toHaveLength(seed.trackingPlan.length);
      fireEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0]);
      expect(exportCsv.mock.calls[0][0]).toBe('personas-events.csv');
      expect(exportCsv.mock.calls[0][1]).toHaveLength(seed.events.length);
    });
  });

  describe('FR-3.3.03 behaviour timeline', () => {
    const path = `/personas?tab=timeline&persona=${cases.driftingPersonaId}&brand=${cases.driftingBrandId}`;
    const line = () => document.querySelector('[data-testid="timeline-chart"] .recharts-line-curve')?.getAttribute('d');
    const total = () => within(tile('Key events in the period')).getByText(/^[\d,]+$/).textContent;

    it('switching the period updates both the line and the summary totals', () => {
      mount(path);
      const [lineBefore, totalBefore, windowBefore] = [line(), total(), screen.getByTestId('timeline-window').textContent];
      expect(lineBefore).toBeTruthy();
      expect(screen.getAllByRole('row')).toHaveLength(8 + 1);
      pick('Period', 'Last 4 weeks');
      expect(line()).not.toBe(lineBefore);
      expect(total()).not.toBe(totalBefore);
      expect(screen.getByTestId('timeline-window').textContent).not.toBe(windowBefore);
      expect(screen.getAllByRole('row')).toHaveLength(4 + 1);
    });

    it('the total on screen is the sum of the rows in the table beside the line', () => {
      mount(path);
      pick('Period', 'Last 13 weeks');
      const cells = within(screen.getByTestId('timeline-table')).getAllByRole('row').slice(1);
      const sum = cells.reduce((t, r) => t + Number(within(r).getAllByRole('cell')[1].textContent?.replace(/,/g, '')), 0);
      expect(total()?.replace(/,/g, '')).toBe(String(sum));
    });

    it('the overlay adds the previous period to the line and the totals', () => {
      mount(path);
      expect(document.querySelectorAll('[data-testid="timeline-chart"] .recharts-line-curve')).toHaveLength(1);
      expect(tile('Previous period')).toBeUndefined();
      fireEvent.click(screen.getByRole('switch', { name: 'Overlay the previous period' }));
      expect(document.querySelectorAll('[data-testid="timeline-chart"] .recharts-line-curve')).toHaveLength(2);
      expect(tile('Previous period')).toBeDefined();
      expect(tile('Change on the previous period')).toHaveTextContent(/[+-]?\d+\.\d%/);
    });

    it('narrows to one key event', () => {
      mount(path);
      const before = total();
      pick('Key event', new RegExp(seed.trackingPlan.find((e) => e.name === cases.driftingEvent)?.label as string));
      expect(total()).not.toBe(before);
    });

    it('explains a persona with no event data, with one way out', () => {
      mount(`/personas?tab=timeline&persona=${cases.noDataPersonaId}`);
      expect(screen.getByText(/so its behaviour is typed/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open events' })).toBeInTheDocument();
    });

    it('reaches the timeline from a card, on that brand', () => {
      mount('/personas');
      fireEvent.click(within(brandBlock(cases.driftingPersonaId, cases.quietBrandId)).getByRole('button', { name: 'Timeline' }));
      expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveTextContent(db.brands.find((b) => b.id === cases.quietBrandId)?.name as string);
    });
  });

  describe('FR-3.3.04 drift alert', () => {
    const alertOn = () => within(brandBlock(cases.driftingPersonaId, cases.driftingBrandId)).queryByTestId('drift-alert');
    const label = seed.trackingPlan.find((e) => e.name === cases.driftingEvent)?.label as string;
    const week = (name: string) => click(name);

    it('appears on the card with the metric, the change and a suggested action, on that brand only', () => {
      mount('/personas');
      const alert = alertOn() as HTMLElement;
      expect(alert).toHaveTextContent(`Drift alert: ${label}`);
      expect(alert).toHaveTextContent(/Change: -\d+\.\d% against a baseline/);
      expect(alert).toHaveTextContent(/Suggested action:/);
      expect(within(brandBlock(cases.driftingPersonaId, cases.quietBrandId)).queryByTestId('drift-alert')).not.toBeInTheDocument();
    });

    it('shows a persona one week out as watched, with no alert', () => {
      mount('/personas');
      const target = card(cases.watchingPersonaId);
      expect(within(target).getByTestId('drift-watching')).toHaveTextContent('1 of the 2 weeks');
      expect(within(target).queryByTestId('drift-alert')).not.toBeInTheDocument();
    });

    it('only the owner can answer', () => {
      mount('/personas', 'CMO');
      const alert = alertOn() as HTMLElement;
      const acknowledge = within(alert).getByRole('button', { name: 'Acknowledge' });
      expect(acknowledge).toBeDisabled();
      expect(within(alert).getByRole('button', { name: 'Open review' })).toBeDisabled();
      fireEvent.click(acknowledge);
      expect(view.decisions).toHaveLength(seed.decisions.length);
      expect(alert).toHaveTextContent(/the persona owner, can answer this/);
    });

    it('acknowledging clears the alert and writes a decision on that crossing', () => {
      mount('/personas', ownerRole);
      fireEvent.click(within(alertOn() as HTMLElement).getByRole('button', { name: 'Acknowledge' }));
      expect(alertOn()).not.toBeInTheDocument();
      expect(view.decisions[0]).toMatchObject({ action: 'Acknowledged', personaId: cases.driftingPersonaId, brandId: cases.driftingBrandId });
      expect(view.decisions[0].crossingKey).not.toBe(cases.acknowledgedKey);
      expect(within(brandBlock(cases.driftingPersonaId, cases.driftingBrandId)).getByTestId('drift-answered')).toHaveTextContent('will not alert again');
      expect(tile('Drift alerts waiting')).toHaveTextContent('0');
    });

    it('an acknowledged alert does not re-fire until the threshold is crossed again', () => {
      const personaName = db.customerPersonas.find((p) => p.id === cases.driftingPersonaId)?.name;
      const brandName = db.brands.find((b) => b.id === cases.driftingBrandId)?.name;
      const pickTarget = () => pick('Simulate on', `${personaName}, ${brandName}, ${label}`);
      const beyond = 'Week beyond the threshold';
      const within_ = 'Week back within the threshold';
      const open = () => screen.queryAllByTestId('personas-drift-row').filter((r) => r.textContent?.includes('Waiting on owner')).length;

      mount('/personas?tab=drift', ownerRole);
      expect(open()).toBe(1);
      fireEvent.click(within(screen.getAllByTestId('personas-drift-row').find((r) => r.textContent?.includes('Waiting on owner')) as HTMLElement).getByRole('button', { name: 'Acknowledge' }));
      expect(open()).toBe(0);
      pickTarget();

      /* Still beyond: the same run, so nothing fires however long it lasts. */
      week(beyond);
      week(beyond);
      expect(open()).toBe(0);
      /* Back inside, then one week out: a new run, but two weeks are needed. */
      week(within_);
      expect(open()).toBe(0);
      week(beyond);
      expect(open()).toBe(0);
      /* The second week of the new run. The alert is back, on a new crossing. */
      week(beyond);
      expect(open()).toBe(1);
      expect(tile('Drift alerts waiting')).toHaveTextContent('1');
    });

    it('opening a review holds the alert, and the owner closes it with an outcome', () => {
      mount('/personas', ownerRole);
      fireEvent.click(within(alertOn() as HTMLElement).getByRole('button', { name: 'Open review' }));
      expect(alertOn()).not.toBeInTheDocument();
      expect(view.decisions[0]).toMatchObject({ action: 'Review opened', closedAt: null });
      cleanup();
      mount('/personas?tab=drift', ownerRole);
      const target = screen.getAllByTestId('personas-drift-row').find((r) => r.textContent?.includes('In review')) as HTMLElement;
      fireEvent.click(within(target).getByRole('button', { name: 'Close review' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close review' }));
      expect(screen.getByText('Choose an outcome.')).toBeInTheDocument();
      pick('Outcome', 'Persona re-cut needed');
      expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Open customer personas' })).toHaveAttribute('href', '/audiences');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close review' }));
      expect(view.decisions[0]).toMatchObject({ outcome: 'Persona re-cut needed', closedAt: DEMO_NOW_ISO });
    });

    it('labels the simulate control, and keeps it from someone who may not use it', () => {
      mount('/personas?tab=drift', 'Content Manager');
      const panel = screen.getByTestId('simulate-panel');
      expect(within(panel).getByText('Simulated')).toBeInTheDocument();
      expect(within(panel).getByRole('button', { name: 'Week beyond the threshold' })).toBeDisabled();
    });

    it('respects the scope and exports it', () => {
      mount('/personas?tab=drift', 'CMO', { brandId: cases.quietBrandId });
      expect(screen.getByText(/None has in this scope/)).toBeInTheDocument();
      cleanup();
      mount('/personas?tab=drift', 'CMO', { brandId: cases.driftingBrandId });
      click(/Export CSV/);
      const rows = exportCsv.mock.calls[0][1] as Record<string, string>[];
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map((r) => r.Brand))).toEqual(new Set([db.brands.find((b) => b.id === cases.driftingBrandId)?.name]));
    });
  });

  describe('FR-3.3.05 lead scoring', () => {
    const draftSet = seed.ruleSets.find((r) => r.id === cases.draftRuleSetId) as ScoringRuleSet;
    const publishedSet = seed.ruleSets.find((r) => r.id === cases.publishedRuleSetId) as ScoringRuleSet;
    const sheet = () => screen.getByRole('dialog');
    const open = (name: string) => click(name);
    const leadScores = () => JSON.stringify(getAutomationSeed().leads.map((l) => l.score));

    it('a CRM admin cannot publish a rule set with no approval record', () => {
      mount('/personas?tab=scoring', 'Platform Admin');
      open(draftSet.name);
      expect(within(sheet()).getByTestId('approval-record')).toHaveTextContent('No approval record for revision 1.');
      expect(within(sheet()).getByTestId('publish-blockers')).toHaveTextContent('No approval record for revision 1. A CRM admin must approve it first.');
      const publish = within(sheet()).getByRole('button', { name: 'Publish' });
      expect(publish).toBeDisabled();
      fireEvent.click(publish);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(ruleSet(draftSet.id).status).toBe('Draft');
      expect(view.approvals).toHaveLength(seed.approvals.length);
    });

    it('shows how many leads would cross before publishing', () => {
      mount('/personas?tab=scoring', 'Platform Admin');
      open(draftSet.name);
      const inputs = { leads: getAutomationSeed().leads, facts: seed.leadFacts, profiles: market.personas };
      const preview = previewRuleSet(draftSet, inputs);
      const panel = within(sheet()).getByTestId('scoring-preview');
      expect(within(panel).getByTestId('preview-crossing')).toHaveTextContent(String(preview.crossing));
      expect(within(panel).getByTestId('preview-above')).toHaveTextContent(`${preview.atOrAbove} of ${preview.leads}`);
      expect(within(panel).getByTestId('preview-falling')).toHaveTextContent(String(preview.fallingBelow));
      expect(within(sheet()).getAllByTestId('personas-preview-row')).toHaveLength(preview.leads);
    });

    it('runs the whole path: analyst sends, CRM admin approves and publishes', () => {
      const scores = leadScores();
      mount('/personas?tab=scoring', 'Campaign Manager');
      open(draftSet.name);
      expect(within(sheet()).getByTestId('publish-blockers')).toHaveTextContent('Only a CRM admin can publish a rule set.');
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Send for approval' }));
      expect(ruleSet(draftSet.id).status).toBe('Awaiting approval');
      expect(within(sheet()).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();

      act(() => view.setRole('Platform Admin'));
      expect(within(sheet()).getByRole('button', { name: 'Publish' })).toBeDisabled();
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Approve' }));
      expect(ruleSet(draftSet.id).status).toBe('Approved');
      expect(view.approvals[0]).toMatchObject({ ruleSetId: draftSet.id, revision: draftSet.revision, decision: 'Approved', approverRole: 'Platform Admin' });
      expect(view.approvals[0].preview.leads).toBeGreaterThan(0);
      expect(within(sheet()).getByTestId('approval-record')).toHaveTextContent('Approved for revision 1');

      fireEvent.click(within(sheet()).getByRole('button', { name: 'Publish' }));
      const confirm = screen.getByRole('alertdialog');
      expect(confirm).toHaveTextContent(/\d+ of \d+ leads in scope would cross the MQL threshold/);
      expect(confirm).toHaveTextContent(`It replaces ${publishedSet.name}`);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Publish rule set' }));
      expect(ruleSet(draftSet.id)).toMatchObject({ status: 'Published', publishedAt: DEMO_NOW_ISO });
      expect(ruleSet(publishedSet.id).status).toBe('Superseded');
      /* The published set is the one a later wave would apply, and no score moved. */
      expect(ruleSetApplying(view.ruleSets, 'BRD-ANY')?.id).toBe(draftSet.id);
      expect(leadScores()).toBe(scores);
    });

    it('a rejection needs a reason, writes a record, and leaves the set unpublishable', () => {
      mount('/personas?tab=scoring', 'Campaign Manager');
      open(draftSet.name);
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Send for approval' }));
      act(() => view.setRole('Platform Admin'));
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Reject' }));
      expect(screen.getByText('Say why, so the analyst knows what to change.')).toBeInTheDocument();
      expect(view.approvals).toHaveLength(seed.approvals.length);
      type('Note for the record', 'The cap is too low.');
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Reject' }));
      expect(view.approvals[0]).toMatchObject({ decision: 'Rejected', note: 'The cap is too low.' });
      expect(ruleSet(draftSet.id).status).toBe('Draft');
      expect(within(sheet()).getByRole('button', { name: 'Publish' })).toBeDisabled();
    });

    it('editing after approval needs a new approval', () => {
      mount('/personas?tab=scoring', 'Campaign Manager');
      open(draftSet.name);
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Send for approval' }));
      act(() => view.setRole('Platform Admin'));
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Approve' }));
      act(() => view.setRole('Campaign Manager'));
      fireEvent.click(within(sheet()).getByRole('button', { name: 'Edit' }));
      type('Score cap', '90');
      click('Save draft');
      expect(ruleSet(draftSet.id)).toMatchObject({ status: 'Draft', revision: 2, scoreCap: 90 });
      act(() => view.setRole('Platform Admin'));
      open(draftSet.name);
      expect(within(sheet()).getByTestId('publish-blockers')).toHaveTextContent('No approval record for revision 2.');
      expect(within(sheet()).getByRole('button', { name: 'Publish' })).toBeDisabled();
    });

    it('updates the preview as the points change, before anything is saved', () => {
      mount('/personas?tab=scoring', 'Campaign Manager');
      click('New rule set');
      const above = () => screen.getByTestId('preview-above').textContent;
      pick('Behaviour rule 1 event', seed.trackingPlan.find((e) => e.applies === 'B2B')?.label as string);
      const before = above();
      type('Behaviour rule 1 points', '60');
      expect(above()).not.toBe(before);
      type('Behaviour rule 1 points', 'lots');
      expect(screen.getByTestId('scoring-preview-off')).toBeInTheDocument();
      expect(view.ruleSets).toHaveLength(seed.ruleSets.length);
    });

    it('errors sit next to the field with a summary, and a failed save keeps the form', () => {
      mount('/personas?tab=scoring', 'Campaign Manager');
      click('New rule set');
      type('Score cap', '10');
      click('Save draft');
      expect(view.ruleSets).toHaveLength(seed.ruleSets.length);
      expect(screen.getByRole('alert')).toHaveTextContent(/items? to fix before saving/);
      expect(screen.getAllByText(`Set a whole score cap from ${MQL_SCORE_THRESHOLD}, the MQL threshold, to 100.`)).toHaveLength(2);
      expect(screen.getByLabelText('Score cap')).toHaveValue('10');
    });

    it('starts a new draft from the published set, with its rules', () => {
      mount('/personas?tab=scoring', 'Campaign Manager');
      open(publishedSet.name);
      fireEvent.click(within(sheet()).getByRole('button', { name: 'New draft from this' }));
      expect(screen.getByLabelText('Name')).toHaveValue(`${publishedSet.name}, revised`);
      click('Save draft');
      expect(view.ruleSets[0]).toMatchObject({ name: `${publishedSet.name}, revised`, status: 'Draft', revision: 1, halfLifeDays: publishedSet.halfLifeDays });
      expect(ruleSet(publishedSet.id).status).toBe('Published');
    });

    it('names the rule set a later wave would apply, and says lead scores are unchanged', () => {
      mount('/personas?tab=scoring', 'CMO');
      const panel = screen.getByTestId('applying-panel');
      expect(panel).toHaveTextContent('Publishing does not change how lifecycle automation scores a lead.');
      expect(within(panel).getByRole('link', { name: 'lifecycle automation' })).toHaveAttribute('href', '/automation');
      expect(within(panel).getAllByTestId('personas-applying-row').every((r) => r.textContent?.includes(`${publishedSet.name}, revision ${publishedSet.revision}`))).toBe(true);
      expect(within(row('personas-rulesets', publishedSet.id)).getByText('Yes')).toBeInTheDocument();
      expect(within(row('personas-rulesets', draftSet.id)).getAllByText('No')).toHaveLength(1);
    });

    it('scopes the preview to the active brand', () => {
      const brandId = getAutomationSeed().leads[0].brandId;
      const brandLeads = getAutomationSeed().leads.filter((l) => l.brandId === brandId).length;
      mount('/personas?tab=scoring', 'CMO', { brandId });
      open(draftSet.name);
      expect(within(sheet()).getAllByTestId('personas-preview-row')).toHaveLength(brandLeads);
      expect(within(sheet()).getAllByTestId('personas-preview-row').length).toBeLessThan(getAutomationSeed().leads.length);
    });

    it('states the role mapping on screen', () => {
      mount('/personas?tab=scoring', 'CMO');
      expect(screen.getByText(/Marketing analyst is the Campaign Manager role\. CRM admin is the Platform Admin role/)).toBeInTheDocument();
    });

    it('holds no contact details in the preview, so its export has nothing to mask', () => {
      mount('/personas?tab=scoring', 'Content Manager');
      open(draftSet.name);
      const panel = within(sheet()).getAllByRole('button', { name: /Export CSV/ })[0];
      fireEvent.click(panel);
      const rows = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      expect(Object.keys(rows[0])).toEqual(['Lead', 'Account', 'Brand', 'Today', 'With these rules', 'Move']);
    });
  });
});
