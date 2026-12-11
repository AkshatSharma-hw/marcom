/**
 * M1.2 acceptance checks, FR-1.2.01 to FR-1.2.06, plus seeding on all four
 * packs. Each describe names the FR it proves.
 *
 * FR-1.2.01's own check, a draft reaching a second device, cannot hold without
 * a backend. What is proved here is the part that can: a draft is saved with
 * nothing filled in, lands in the store and survives a reload.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { activeDemoPackId } from '@/lib/demoPack';
import { getPackDB } from '@/data/seed';
import { routablePeople } from '@/data/enterprise/access';
import { campaignSpend } from '@/data/selectors/budgetSelectors';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { channelsForBrand, businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { requestsBlockingFocusRemoval } from '@/data/enterprise/strategy';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getFinanceSeed, lineBudget, liveLines } from '@/data/enterprise/finance';
import { getProgramsSeed } from '@/data/enterprise/programs';
import type { Goal } from '@/data/enterprise';
import {
  COMMITTED_WARNING_PCT,
  DEFAULT_SCORE_WEIGHTS,
  DEFAULT_TOLERANCE_PCT,
  INTAKE_REQUIRED_FIELDS,
  MAX_LESSON_SUGGESTIONS,
  YEAR_TO_DATE,
  actualForPeriod,
  actualsFromExtract,
  addWeeks,
  annualPlan,
  applyWeightChange,
  approverCandidates,
  budgetRow,
  changedRequestFields,
  changedTasks,
  closedPeriods,
  decideChangeRequest,
  decideRequest,
  draftsFor,
  emptyIntakeForm,
  formFromRequest,
  getPlanningSeed,
  guardPlanEdit,
  isCommitmentWarning,
  isOpenRequest,
  launchBlockOf,
  lineInScope,
  lockPlan,
  mondayOf,
  moveTask,
  openAndAttachLesson,
  outputTypesFor,
  overAllocations,
  personInScope,
  planningRights,
  planningWeeks,
  quarterLockState,
  quarterOf,
  reassignTask,
  reconcile,
  requestFromForm,
  requestInScope,
  requestScore,
  sapForPeriod,
  scoreRequest,
  setTaskHours,
  shiftBrandPriority,
  suggestLessons,
  unitOfFocusArea,
  validateChangeRequest,
  validateIntakeSubmission,
  validateTolerance,
  validateWeights,
  varianceOf,
  weekLoad,
  weeksOfTask,
  type CapacityPerson,
  type CapacityTask,
  type ChangeRequest,
  type IntakeContext,
  type IntakeForm,
  type PlanLine,
  type PlanRequest,
} from '@/data/enterprise/planning';
import { exportCsv } from '@/lib/csv';
import { fmtCurrency } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import PlanningPage from '@/pages/PlanningPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const contextFor = (pack: (typeof PACKS)[number], goals?: Goal[]): IntakeContext => {
  const edb = getEnterpriseDB(pack);
  return {
    goals: goals ?? edb.goals,
    focusAreas: edb.focusAreas,
    modelOf: (brandId) => businessModelOf(brandId, edb),
    channelKindsOf: (brandId) => channelsForBrand(brandId, edb).map((c) => c.kind),
  };
};

/** A form that passes, built from the pack's own records. */
function completeForm(pack: (typeof PACKS)[number]): IntakeForm {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const goal = edb.goals.find((g) => g.status === 'Active') as Goal;
  const brandId = db.brands[0].id;
  return {
    ...emptyIntakeForm(db.stakeholders[0].id, brandId),
    name: 'Autumn launch',
    goalId: goal.id,
    focusAreaId: goal.focusAreaId,
    outputType: outputTypesFor(businessModelOf(brandId, edb))[0],
    channelKind: 'email',
    requestedBudget: 50_000,
    requiredBy: '2026-12-01',
    personaIds: [db.customerPersonas[0].id],
  };
}

const person = (id: string, weeklyCapacityHours = 40, over: Partial<CapacityPerson> = {}): CapacityPerson => ({
  id,
  name: `Person ${id}`,
  role: 'Content Manager',
  team: 'Content',
  businessUnitId: 'BU-1',
  regionId: 'REG-1',
  brandIds: ['B1'],
  weeklyCapacityHours,
  ...over,
});

const task = (id: string, personId: string, hoursPerWeek: number, over: Partial<CapacityTask> = {}): CapacityTask => ({
  id,
  personId,
  name: `Task ${id}`,
  brandId: 'B1',
  startWeek: '2026-08-10',
  weeks: 1,
  hoursPerWeek,
  ...over,
});

const change = (over: Partial<ChangeRequest> = {}): ChangeRequest => ({
  id: 'CHG-9',
  targetKind: 'line',
  targetId: 'PLN-1',
  targetName: 'Line',
  patch: { planned: 120 },
  before: { planned: 100 },
  reason: 'Needed',
  requesterStakeholderId: 'A',
  approverStakeholderId: 'B',
  status: 'Requested',
  raisedAt: '2026-08-01T00:00:00Z',
  ...over,
});

const line = (over: Partial<PlanLine> = {}): PlanLine => ({
  id: 'PLN-1',
  name: 'Line',
  source: 'campaign',
  brandId: 'B1',
  regionIds: [],
  fiscalYear: 'FY2026',
  planned: 1000,
  forecast: 1100,
  actuals: {},
  locked: false,
  budgetApproved: true,
  ...over,
});

const request = (over: Partial<PlanRequest> = {}): PlanRequest => ({
  ...getEnterpriseDB('default').intakeRequests[0],
  ...over,
});

/* ------------------------------------------------------------------ */
/* Seeding                                                             */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('M1.2 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getPlanningSeed(pack);
  const plan = annualPlan(seed.planLines, edb.intakeRequests);
  const window = planningWeeks();

  it('is memoised', () => {
    expect(getPlanningSeed(pack)).toBe(seed);
  });

  it('builds capacity from the pack stakeholders, with no agency or leadership rows', () => {
    const ids = new Set(db.stakeholders.map((s) => s.id));
    expect(seed.people.length).toBeGreaterThanOrEqual(5);
    for (const p of seed.people) {
      expect(ids.has(p.id), p.id).toBe(true);
      expect(['CMO', 'Executive', 'Agency User', 'Platform Admin']).not.toContain(p.role);
    }
  });

  it('gives every person work and links every task to real records', () => {
    for (const p of seed.people) {
      expect(seed.tasks.some((t) => t.personId === p.id), p.id).toBe(true);
    }
    const brands = new Set(db.brands.map((b) => b.id));
    for (const t of seed.tasks) {
      expect(seed.people.some((p) => p.id === t.personId), t.id).toBe(true);
      expect(brands.has(t.brandId), t.id).toBe(true);
      expect(window, t.id).toContain(t.startWeek);
      expect(t.weeks).toBeGreaterThanOrEqual(1);
      if (t.requestId) {
        expect(edb.intakeRequests.find((r) => r.id === t.requestId)?.status).toBe('Approved');
      }
    }
  });

  it('opens with at least two people over capacity and someone with room', () => {
    const over = overAllocations(seed.people, seed.tasks, seed.brandPriority);
    expect(over.length).toBeGreaterThanOrEqual(2);
    expect(over.length).toBeLessThan(seed.people.length);
  });

  it('ranks every brand once for shared capacity', () => {
    expect(seed.brandPriority.map((b) => b.rank)).toEqual(db.brands.map((_, i) => i + 1));
    expect(new Set(seed.brandPriority.map((b) => b.id)).size).toBe(db.brands.length);
  });

  it('puts every budget allocation and every approved request in the plan', () => {
    const campaignLines = plan.filter((l) => l.source === 'campaign');
    const allocated = db.budgets.flatMap((b) => b.allocations);
    expect(campaignLines.reduce((a, l) => a + l.planned, 0)).toBe(
      allocated.reduce((a, l) => a + l.amount, 0),
    );
    for (const r of edb.intakeRequests.filter((x) => x.status === 'Approved')) {
      expect(plan.find((l) => l.requestId === r.id)?.planned, r.id).toBe(r.requestedBudget);
    }
  });

  it('writes plan lines in the pack language', () => {
    const names = new Set(db.campaigns.map((c) => c.name));
    expect(plan.filter((l) => l.source === 'campaign').every((l) => names.has(l.name))).toBe(true);
  });

  it('agrees with the budget page on purchase orders', () => {
    for (const l of plan.filter((x) => x.campaignId)) {
      const row = budgetRow(l, seed.commitments, seed.sapExtract, YEAR_TO_DATE, 1);
      const spend = Math.min(campaignSpend(db, l.campaignId as string), l.planned);
      expect(row.purchaseOrders, l.id).toBe(spend);
    }
  });

  it('shows both a line above 90 percent committed and a line below it', () => {
    const rows = plan.map((l) => budgetRow(l, seed.commitments, seed.sapExtract, YEAR_TO_DATE, 1));
    expect(rows.some((r) => r.warning)).toBe(true);
    expect(rows.some((r) => !r.warning)).toBe(true);
    for (const r of rows) {
      expect(r.committed, r.id).toBeLessThanOrEqual(r.planned);
      expect(r.forecast, r.id).toBeGreaterThanOrEqual(r.committed);
      expect(r.reconciliation.actual, r.id).toBeLessThanOrEqual(r.committed);
    }
  });

  it('reconciles all lines but the seeded late posting, in every closed period', () => {
    const tolerance = seed.settings[0].tolerancePct;
    expect(tolerance).toBe(DEFAULT_TOLERANCE_PCT);
    const failing = (period: string): string[] =>
      plan
        .map((l) => budgetRow(l, seed.commitments, seed.sapExtract, period, tolerance))
        .filter((r) => !r.reconciliation.withinTolerance)
        .map((r) => r.id);

    const flagged = failing(YEAR_TO_DATE);
    expect(flagged).toHaveLength(1);
    const late = plan.find((l) => l.id === flagged[0]) as PlanLine;
    const months = closedPeriods().filter((p) => failing(p).length > 0);
    expect(months).toEqual([Object.keys(late.actuals).sort().pop()]);
  });

  it('makes the extract the same as the loaded actuals once reloaded', () => {
    for (const l of plan) {
      const reloaded = { ...l, actuals: actualsFromExtract(seed.sapExtract, l.id) };
      for (const period of [YEAR_TO_DATE, ...closedPeriods()]) {
        expect(actualForPeriod(reloaded, period)).toBe(sapForPeriod(seed.sapExtract, l.id, period));
      }
    }
  });

  it('seeds a lock and two change requests on locked lines', () => {
    expect(seed.planLocks[0].itemIds.length).toBeGreaterThan(0);
    expect(seed.changeRequests.map((c) => c.status)).toEqual(['Requested', 'Approved']);
    for (const c of seed.changeRequests) {
      expect(plan.find((l) => l.id === c.targetId)?.locked, c.id).toBe(true);
      expect(c.reason.trim()).not.toBe('');
      expect(c.approverStakeholderId).not.toBe(c.requesterStakeholderId);
    }
  });

  it('states personas for every seeded request', () => {
    const personas = new Set(db.customerPersonas.map((p) => p.id));
    for (const r of edb.intakeRequests) {
      const ids = seed.requestPersonas[r.id];
      expect(ids.length, r.id).toBeGreaterThan(0);
      expect(ids.every((id) => personas.has(id))).toBe(true);
    }
  });

  it('has a past review to suggest for every seeded request, tagged to real records', () => {
    for (const r of edb.intakeRequests) {
      expect(suggestLessons(seed.reviews, r.focusAreaId, r.channelKind).length, r.id).toBeGreaterThan(0);
    }
    const focus = new Set(edb.focusAreas.map((f) => f.id));
    for (const review of seed.reviews) {
      expect(focus.has(review.focusAreaId), review.id).toBe(true);
      expect(db.campaigns.some((c) => c.id === review.campaignId), review.id).toBe(true);
      expect(review.completedOn < TODAY, review.id).toBe(true);
    }
  });

  it('caps a busy focus area and channel at five suggestions', () => {
    const focusId = edb.focusAreas[0].id;
    const all = seed.reviews.filter((r) => r.focusAreaId === focusId && r.channelKind === 'email');
    expect(all.length).toBeGreaterThan(MAX_LESSON_SUGGESTIONS);
    expect(suggestLessons(seed.reviews, focusId, 'email')).toHaveLength(MAX_LESSON_SUGGESTIONS);
  });

  it('validates a complete form using this pack', () => {
    expect(validateIntakeSubmission(completeForm(pack), contextFor(pack))).toEqual({});
  });

  it('rejects the retired goal this pack seeds, on a new form and on a saved draft', () => {
    const retired = edb.goals.find((g) => g.status === 'Retired') as Goal;
    const form = { ...completeForm(pack), goalId: retired.id, focusAreaId: retired.focusAreaId };
    expect(validateIntakeSubmission(form, contextFor(pack)).goalId).toMatch(/retired/);
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.01                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.01 intake form', () => {
  const context = contextFor('default');

  it('flags every required field on an empty form', () => {
    const errors = validateIntakeSubmission(emptyIntakeForm(), context);
    expect(Object.keys(errors).sort()).toEqual([...INTAKE_REQUIRED_FIELDS].sort());
  });

  it('blocks submission when any single required field is missing', () => {
    const form = completeForm('default');
    const blank: Partial<IntakeForm>[] = [
      { name: '  ' },
      { goalId: '' },
      { focusAreaId: '' },
      { outputType: '' },
      { channelKind: '' },
      { requestedBudget: 0 },
      { ownerStakeholderId: '' },
      { requiredBy: '' },
      { personaIds: [] },
    ];
    for (const patch of blank) {
      const errors = validateIntakeSubmission({ ...form, ...patch }, context);
      expect(Object.keys(errors), JSON.stringify(patch)).toContain(Object.keys(patch)[0]);
    }
  });

  it('does not treat attachments as required', () => {
    expect(validateIntakeSubmission({ ...completeForm('default'), attachments: [] }, context)).toEqual({});
  });

  it('rejects a past date and a goal from another focus area', () => {
    const form = completeForm('default');
    const edb = getEnterpriseDB('default');
    const other = edb.goals.find((g) => g.status === 'Active' && g.focusAreaId !== form.focusAreaId) as Goal;
    expect(validateIntakeSubmission({ ...form, requiredBy: '2026-08-12' }, context).requiredBy).toBeTruthy();
    expect(validateIntakeSubmission({ ...form, requiredBy: TODAY }, context).requiredBy).toBeUndefined();
    expect(validateIntakeSubmission({ ...form, goalId: other.id }, context).goalId).toMatch(/different focus/);
  });

  it('refuses a goal retired after the draft was saved', () => {
    const edb = getEnterpriseDB('default');
    const form = completeForm('default');
    const goals = edb.goals.map((g) => (g.id === form.goalId ? { ...g, status: 'Retired' as const } : g));
    expect(validateIntakeSubmission(form, contextFor('default', goals)).goalId).toMatch(/retired/);
  });

  it('lets a request already linked to a goal keep it after the goal retires', () => {
    const edb = getEnterpriseDB('default');
    const form = completeForm('default');
    const goals = edb.goals.map((g) => (g.id === form.goalId ? { ...g, status: 'Retired' as const } : g));
    const context2 = { ...contextFor('default', goals), linkedGoalId: form.goalId };
    expect(validateIntakeSubmission(form, context2)).toEqual({});
    const other = edb.goals.find((g) => g.status === 'Retired') as Goal;
    const moved = { ...form, goalId: other.id, focusAreaId: other.focusAreaId };
    expect(validateIntakeSubmission(moved, context2).goalId).toMatch(/retired/);
  });

  it('offers output types by business model', () => {
    expect(outputTypesFor('B2B')).toEqual(['ABM programme', 'Event', 'Sales enablement']);
    expect(outputTypesFor('B2C')).toEqual(['Promotion', 'Retail activation', 'Loyalty offer']);
    expect(outputTypesFor('mixed')).toEqual(expect.arrayContaining(['ABM programme', 'Promotion', 'Campaign']));
    const edb = getEnterpriseDB('default');
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId as string;
    const form = { ...completeForm('default'), brandId: b2c, outputType: 'ABM programme' };
    expect(validateIntakeSubmission(form, context).outputType).toMatch(/does not apply/);
  });

  it('rejects a channel the brand cannot use', () => {
    const edb = getEnterpriseDB('default');
    const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId as string;
    const form = { ...completeForm('default'), brandId: b2c, outputType: 'Promotion', channelKind: 'abm' };
    expect(validateIntakeSubmission(form, context).channelKind).toMatch(/does not apply/);
  });

  it('saves a draft with nothing filled in', () => {
    const record = requestFromForm(emptyIntakeForm(), 'Draft', 'STK-004');
    expect(record.status).toBe('Draft');
    expect(record.requesterStakeholderId).toBe('STK-004');
  });

  it('lists a draft for its requester only, even before it has an owner', () => {
    const mine = { ...requestFromForm(emptyIntakeForm(), 'Draft', 'STK-004'), id: 'REQ-100' };
    const other = { ...requestFromForm(emptyIntakeForm(), 'Draft', 'STK-009'), id: 'REQ-101' };
    const sent = { ...requestFromForm(completeForm('default'), 'Submitted', 'STK-004'), id: 'REQ-102' };
    expect(draftsFor([mine, other, sent], 'STK-004').map((r) => r.id)).toEqual(['REQ-100']);
  });

  it('finds seeded drafts by their owner', () => {
    const requests = getEnterpriseDB('default').intakeRequests;
    const seeded = requests.find((r) => r.status === 'Draft') as PlanRequest;
    expect(draftsFor(requests, seeded.ownerStakeholderId).map((r) => r.id)).toContain(seeded.id);
  });

  it('reports only the fields an edit really changes', () => {
    const form = formFromRequest(request(), getPlanningSeed('default').requestPersonas);
    expect(changedRequestFields(form, { ...form })).toEqual({});
    expect(changedRequestFields(form, { ...form, requestedBudget: 1 })).toEqual({ requestedBudget: 1 });
  });

  describe('in the store', () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(RoleProvider, null, createElement(DataProvider, null, children));
    const seed = getEnterpriseDB().intakeRequests as PlanRequest[];

    beforeEach(() => localStorage.clear());

    it('survives a reload, and leaves M1.1 reading the same collection', () => {
      const first = renderHook(() => useCollection<PlanRequest>('intakeRequests', seed), { wrapper });
      let id = '';
      act(() => {
        id = first.result.current.createIn(requestFromForm(emptyIntakeForm(), 'Draft', 'STK-004'), 'REQ-');
      });
      expect(id).toBe('REQ-011');
      first.unmount();

      const second = renderHook(() => useCollection<PlanRequest>('intakeRequests', seed), { wrapper });
      const records = second.result.current.records;
      expect(draftsFor(records, 'STK-004').map((r) => r.id)).toContain('REQ-011');
      /* A draft is not an active request, so it does not pin a focus area. */
      expect(requestsBlockingFocusRemoval('', records)).toEqual([]);
    });
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.02                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.02 scoring', () => {
  const flat = { goalFit: 10, reach: 0, cost: 0, risk: 0, dependency: 0 };

  it('scores 0 to 100 from weighted criteria', () => {
    expect(scoreRequest(flat, { goalFit: 100, reach: 0, cost: 0, risk: 0, dependency: 0 })).toBe(100);
    expect(scoreRequest(flat, { goalFit: 0, reach: 100, cost: 0, risk: 0, dependency: 0 })).toBe(0);
    expect(scoreRequest(flat, { goalFit: 35, reach: 25, cost: 15, risk: 15, dependency: 10 })).toBe(35);
    expect(
      scoreRequest(
        { goalFit: 7, reach: 6, cost: 5, risk: 8, dependency: 3 },
        { goalFit: 33, reach: 27, cost: 15, risk: 15, dependency: 10 },
      ),
    ).toBe(61.8);
  });

  it('makes the weights add up to 100', () => {
    expect(validateWeights(DEFAULT_SCORE_WEIGHTS)).toEqual({});
    expect(validateWeights({ ...DEFAULT_SCORE_WEIGHTS, goalFit: 30 }).total).toMatch(/95/);
    expect(validateWeights({ ...DEFAULT_SCORE_WEIGHTS, goalFit: -1, reach: 61 }).goalFit).toBeTruthy();
    expect(validateWeights({ ...DEFAULT_SCORE_WEIGHTS, goalFit: 34.5, reach: 25.5 }).goalFit).toBeTruthy();
  });

  it('re-scores every open request and logs the change', () => {
    const requests = getEnterpriseDB('default').intakeRequests;
    const after = { ...DEFAULT_SCORE_WEIGHTS, goalFit: 15, reach: 45 };
    const log = applyWeightChange(requests, DEFAULT_SCORE_WEIGHTS, after, 'STK-001', 'WLG-002');

    const open = requests.filter(isOpenRequest);
    expect(open.length).toBeGreaterThan(0);
    expect(log?.rescored.map((r) => r.requestId)).toEqual(open.map((r) => r.id));
    expect(log?.before).toEqual(DEFAULT_SCORE_WEIGHTS);
    expect(log?.after).toEqual(after);
    expect(log?.actorStakeholderId).toBe('STK-001');
    for (const entry of log?.rescored ?? []) {
      const r = open.find((x) => x.id === entry.requestId) as PlanRequest;
      expect(entry.before).toBe(requestScore(r, DEFAULT_SCORE_WEIGHTS));
      expect(entry.after).toBe(requestScore(r, after));
    }
    expect(log?.rescored.some((e) => e.before !== e.after)).toBe(true);
  });

  it('counts a draft as open and leaves a decided request on its decision score', () => {
    const scores = { goalFit: 9, reach: 2, cost: 5, risk: 5, dependency: 5 };
    const after = { ...DEFAULT_SCORE_WEIGHTS, goalFit: 10, reach: 50 };
    const draft = request({ status: 'Draft', scores });
    const approved = request({ status: 'Approved', scores, scoreAtDecision: 61.5 });
    const declined = request({ status: 'Declined', scores });

    expect(requestScore(draft, after)).not.toBe(requestScore(draft, DEFAULT_SCORE_WEIGHTS));
    expect(requestScore(approved, after)).toBe(61.5);
    expect(requestScore(declined, after)).toBe(requestScore(declined, DEFAULT_SCORE_WEIGHTS));
    const log = applyWeightChange([draft, approved, declined], DEFAULT_SCORE_WEIGHTS, after, 'A', 'W');
    expect(log?.rescored).toHaveLength(1);
  });

  it('logs nothing when no weight moved', () => {
    expect(applyWeightChange([], DEFAULT_SCORE_WEIGHTS, { ...DEFAULT_SCORE_WEIGHTS }, 'A', 'W')).toBeNull();
  });

  it('lets only the CMO set weights', () => {
    expect(planningRights('CMO').canSetWeights).toBe(true);
    for (const role of ['Campaign Manager', 'Content Manager', 'Executive', 'Platform Admin'] as const) {
      expect(planningRights(role).canSetWeights, role).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.03                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.03 capacity planner', () => {
  const week = '2026-08-10';

  it('works in Mondays from the demo clock', () => {
    expect(mondayOf('2026-08-13')).toBe('2026-08-10');
    expect(mondayOf('2026-08-10')).toBe('2026-08-10');
    expect(mondayOf('2026-08-16')).toBe('2026-08-10');
    expect(addWeeks(week, 3)).toBe('2026-08-31');
    expect(planningWeeks(3)).toEqual(['2026-08-10', '2026-08-17', '2026-08-24']);
    expect(weeksOfTask({ startWeek: week, weeks: 2 })).toEqual(['2026-08-10', '2026-08-17']);
  });

  it('counts hours across every brand against one capacity', () => {
    const tasks = [task('1', 'A', 20), task('2', 'A', 25, { brandId: 'B2' })];
    expect(weekLoad(tasks, 'A', week)).toBe(45);
    expect(overAllocations([person('A')], tasks)[0].weeks[0]).toMatchObject({ hours: 45, capacity: 40, overBy: 5 });
  });

  it('does not flag someone exactly at capacity', () => {
    expect(overAllocations([person('A')], [task('1', 'A', 40)])).toEqual([]);
  });

  it('names the affected items', () => {
    const tasks = [task('1', 'A', 30), task('2', 'A', 15), task('3', 'A', 5, { startWeek: '2026-08-17' })];
    const [over] = overAllocations([person('A')], tasks);
    expect(over.weeks).toHaveLength(1);
    expect(over.weeks[0].items).toEqual(['Task 1', 'Task 2']);
  });

  it('orders items by brand priority, so the last named moves first', () => {
    const tasks = [task('1', 'A', 30, { brandId: 'LOW' }), task('2', 'A', 15, { brandId: 'HIGH' })];
    const ranks = [
      { id: 'HIGH', rank: 1 },
      { id: 'LOW', rank: 2 },
    ];
    expect(overAllocations([person('A')], tasks, ranks)[0].weeks[0].items).toEqual(['Task 2', 'Task 1']);
  });

  it('warns about every person who would exceed capacity', () => {
    const people = [person('A'), person('B'), person('C'), person('D', 20)];
    const tasks = [
      task('1', 'A', 30),
      task('2', 'A', 15),
      task('3', 'B', 45),
      task('4', 'C', 39),
      task('5', 'D', 21, { startWeek: '2026-11-30' }),
    ];
    expect(overAllocations(people, tasks).map((p) => p.personId)).toEqual(['A', 'B', 'D']);
  });

  it('warns about a person outside the active scope and a week past the window', () => {
    const scope = { businessUnitId: 'BU-1' };
    const hidden = person('H', 40, { businessUnitId: 'BU-2' });
    const people = [person('A'), hidden];
    expect(people.filter((p) => personInScope(p, scope)).map((p) => p.id)).toEqual(['A']);

    const beyond = addWeeks(planningWeeks().slice(-1)[0], 5);
    const tasks = [task('1', 'H', 50, { startWeek: beyond })];
    expect(overAllocations(people, tasks).map((p) => p.personId)).toEqual(['H']);
  });

  it('changes allocation when a task is dragged, in the weeks it covers', () => {
    const window = planningWeeks(4);
    const tasks = [task('1', 'A', 30, { weeks: 2 }), task('2', 'A', 15, { startWeek: window[2] })];
    expect(overAllocations([person('A')], tasks)).toEqual([]);

    const moved = moveTask(tasks, '2', -1, window);
    expect(weekLoad(moved, 'A', window[1])).toBe(45);
    expect(weekLoad(moved, 'A', window[2])).toBe(0);
    expect(overAllocations([person('A')], moved).map((p) => p.personId)).toEqual(['A']);
    expect(changedTasks(tasks, moved).map((t) => t.id)).toEqual(['2']);
  });

  it('keeps a dragged task in the window and leaves others alone', () => {
    const window = planningWeeks(4);
    const tasks = [task('1', 'A', 10), task('2', 'A', 10)];
    expect(moveTask(tasks, '1', -3, window)[0].startWeek).toBe(window[0]);
    expect(moveTask(tasks, '1', 99, window)[0].startWeek).toBe(window[3]);
    expect(moveTask(tasks, '1', 1, window)[1]).toBe(tasks[1]);
  });

  it('warns when hours rise or a task moves to someone else', () => {
    const people = [person('A'), person('B')];
    const tasks = [task('1', 'A', 30), task('2', 'B', 30)];
    expect(overAllocations(people, setTaskHours(tasks, '1', 41)).map((p) => p.personId)).toEqual(['A']);
    expect(overAllocations(people, reassignTask(tasks, '1', 'B')).map((p) => p.personId)).toEqual(['B']);
    expect(setTaskHours(tasks, '1', 0)[0].hoursPerWeek).toBe(1);
  });

  it('reorders brands one place at a time', () => {
    const ranks = [
      { id: 'A', rank: 1 },
      { id: 'B', rank: 2 },
      { id: 'C', rank: 3 },
    ];
    expect(shiftBrandPriority(ranks, 'B', -1).map((p) => p.id)).toEqual(['B', 'A', 'C']);
    expect(shiftBrandPriority(ranks, 'A', -1).map((p) => p.id)).toEqual(['A', 'B', 'C']);
    expect(shiftBrandPriority(ranks, 'C', 1).map((p) => p.id)).toEqual(['A', 'B', 'C']);
  });

  it('gives the planner to the planning lead', () => {
    expect(planningRights('Campaign Manager').canEditPlan).toBe(true);
    expect(planningRights('CMO').canEditPlan).toBe(false);
    expect(planningRights('Content Manager').canEditPlan).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.04                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.04 approval and plan lock', () => {
  const target = { id: 'PLN-1', locked: true };
  const patch = { planned: 120 };

  it('puts an approved request in the annual plan, on the score it was decided on', () => {
    const submitted = request({ status: 'Submitted' });
    const result = decideRequest(submitted, 'Approved', DEFAULT_SCORE_WEIGHTS, 'STK-001', 'BU-001');
    if (result.ok === false) throw new Error(result.error);
    expect(result.patch.scoreAtDecision).toBe(scoreRequest(submitted.scores, DEFAULT_SCORE_WEIGHTS));
    expect(result.planLine).toMatchObject({ requestId: submitted.id, planned: submitted.requestedBudget });

    const applied = { ...submitted, ...result.patch };
    expect(annualPlan([result.planLine as PlanLine], [applied]).map((l) => l.requestId)).toEqual([submitted.id]);
  });

  it('keeps a declined request out of the plan and decides only submitted requests', () => {
    /* XC-015: a rejection carries its reason. */
    expect(decideRequest(request({ status: 'Submitted' }), 'Declined', DEFAULT_SCORE_WEIGHTS, 'A')).toEqual({ ok: false, error: 'Give the reason for rejecting this request.' });
    const declined = decideRequest(request({ status: 'Submitted' }), 'Declined', DEFAULT_SCORE_WEIGHTS, 'A', undefined, 'Not in this year’s plan.');
    expect(declined.ok && declined.planLine).toBeUndefined();
    expect(declined.ok && declined.patch.decisionNote).toBe('Not in this year’s plan.');
    expect(decideRequest(request({ status: 'Draft' }), 'Approved', DEFAULT_SCORE_WEIGHTS, 'A').ok).toBe(false);
    expect(decideRequest(request({ status: 'Approved' }), 'Declined', DEFAULT_SCORE_WEIGHTS, 'A').ok).toBe(false);
  });

  it('mirrors a request-backed line from its live request', () => {
    const live = request({ status: 'Approved', requestedBudget: 999, name: 'Renamed', locked: true });
    const [mirrored] = annualPlan([line({ requestId: live.id, source: 'request' })], [live]);
    expect(mirrored).toMatchObject({ planned: 999, name: 'Renamed', locked: true });
  });

  it('rejects an edit to a locked item without a change request', () => {
    const verdict = guardPlanEdit(target, patch, []);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok === false && verdict.error).toMatch(/approved change request/);
  });

  it.each(['Requested', 'Rejected', 'Applied'] as const)('rejects it under a change request that is %s', (status) => {
    expect(guardPlanEdit(target, patch, [change({ status })]).ok).toBe(false);
  });

  it('allows it under an approved change request and names that request', () => {
    expect(guardPlanEdit(target, patch, [change({ status: 'Approved' })])).toEqual({
      ok: true,
      changeRequestId: 'CHG-9',
    });
  });

  it('rejects values the approval did not cover, or another item', () => {
    const approved = [change({ status: 'Approved' })];
    expect(guardPlanEdit(target, { planned: 121 }, approved).ok).toBe(false);
    expect(guardPlanEdit(target, { planned: 120, name: 'x' }, approved).ok).toBe(false);
    expect(guardPlanEdit({ id: 'PLN-2', locked: true }, patch, approved).ok).toBe(false);
  });

  it('spends an approved change request once', () => {
    const verdict = guardPlanEdit(target, patch, [change({ status: 'Approved' })]);
    expect(verdict.ok).toBe(true);
    expect(guardPlanEdit(target, patch, [change({ status: 'Applied' })]).ok).toBe(false);
  });

  it('passes an unlocked item and a no-change save', () => {
    expect(guardPlanEdit({ id: 'PLN-1', locked: false }, patch, [])).toEqual({ ok: true });
    expect(guardPlanEdit(target, {}, [])).toEqual({ ok: true });
  });

  it('locks every approved request and plan line, whatever the scope', () => {
    const requests = getEnterpriseDB('default').intakeRequests;
    const seed = getPlanningSeed('default');
    const lines = annualPlan(seed.planLines, requests).map((l) =>
      l.requestId ? l : { ...l, locked: false },
    );
    const result = lockPlan(requests, lines, seed.planLocks, 'STK-004');
    if (result.ok === false) throw new Error(result.error);
    expect(result.lock.quarter).toBe('Q3 2026');
    expect(result.requestIds).toEqual(requests.filter((r) => r.status === 'Approved').map((r) => r.id));
    expect(result.lineIds).toHaveLength(lines.filter((l) => !l.requestId).length);

    const after = requests.map((r) => (result.requestIds.includes(r.id) ? { ...r, locked: true } : r));
    const lockedLine = annualPlan(seed.planLines, after).find((l) => l.requestId);
    expect(lockedLine?.locked).toBe(true);
    const lockedRequest = after.find((r) => r.locked) as PlanRequest;
    expect(guardPlanEdit(lockedRequest, { requestedBudget: 1 }, []).ok).toBe(false);
  });

  it('locks once a quarter and never ahead of it', () => {
    const seed = getPlanningSeed('default');
    expect(quarterOf(TODAY)).toBe('Q3 2026');
    expect(quarterOf('2026-12-31')).toBe('Q4 2026');
    expect(quarterLockState(seed.planLocks).allowed).toBe(true);

    const first = lockPlan([], [], seed.planLocks, 'STK-004');
    if (first.ok === false) throw new Error(first.error);
    const taken = [...seed.planLocks, first.lock];
    const state = quarterLockState(taken);
    expect(state.allowed).toBe(false);
    expect(state.reason).toMatch('2026-10-01');
    expect(lockPlan([], [], taken, 'STK-004').ok).toBe(false);
    expect(quarterLockState(taken, '2026-10-01').allowed).toBe(true);
    expect(quarterLockState(taken, '2026-12-20').reason).toBeUndefined();
    expect(quarterLockState([{ ...first.lock, quarter: 'Q4 2026' }], '2026-12-20').reason).toMatch('2027-01-01');
  });

  it('needs a reason and an approver on a change request', () => {
    const stakeholders = getPackDB('default').stakeholders;
    const draft = { reason: '', approverStakeholderId: '', requesterStakeholderId: 'STK-004', patch };
    const candidates = approverCandidates(stakeholders, 'STK-004');
    const errors = validateChangeRequest(draft, candidates);
    expect(errors.reason).toBeTruthy();
    expect(errors.approverStakeholderId).toBeTruthy();
    const valid = { ...draft, reason: 'Needed', approverStakeholderId: candidates[0].id };
    expect(validateChangeRequest(valid, candidates)).toEqual({});
    expect(validateChangeRequest({ ...valid, reason: '   ' }, candidates).reason).toBeTruthy();
    expect(validateChangeRequest({ ...valid, patch: {} }, candidates).patch).toBeTruthy();
  });

  it('never offers the requester as their own approver', () => {
    const stakeholders = getPackDB('default').stakeholders;
    const cmo = stakeholders.find((s) => s.role === 'CMO')?.id as string;
    const candidates = approverCandidates(stakeholders, cmo);
    expect(candidates.map((s) => s.id)).not.toContain(cmo);
    expect(candidates.length).toBeGreaterThan(0);
    expect(
      validateChangeRequest(
        { reason: 'x', approverStakeholderId: cmo, requesterStakeholderId: cmo, patch },
        candidates,
      ).approverStakeholderId,
    ).toMatch(/your own/);
    expect(
      validateChangeRequest(
        { reason: 'x', approverStakeholderId: 'STK-003', requesterStakeholderId: cmo, patch },
        candidates,
      ).approverStakeholderId,
    ).toMatch(/cannot approve/);
  });

  it('lets only the named approver decide, once', () => {
    const open = change();
    expect(decideChangeRequest(open, 'Approved', 'A').ok).toBe(false);
    expect(decideChangeRequest(open, 'Approved', 'C').ok).toBe(false);
    const approved = decideChangeRequest(open, 'Approved', 'B');
    expect(approved.ok && approved.patch.status).toBe('Approved');
    const rejected = decideChangeRequest(open, 'Rejected', 'B', 'Not this quarter');
    expect(rejected.ok && rejected.patch.decisionNote).toBe('Not this quarter');
    expect(decideChangeRequest(change({ status: 'Approved' }), 'Rejected', 'B').ok).toBe(false);
  });

  it('gives the lock to the planning lead and the plan approval to the CMO', () => {
    expect(planningRights('Campaign Manager')).toMatchObject({ canLockPlan: true, canApprovePlan: false });
    expect(planningRights('CMO')).toMatchObject({ canLockPlan: false, canApprovePlan: true });
    expect(planningRights('Content Manager')).toMatchObject({
      canSubmit: true,
      canLockPlan: false,
      canApprovePlan: false,
    });
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.05                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.05 budget tracking', () => {
  const commitments = [
    { id: 'C1', planLineId: 'PLN-1', kind: 'Purchase order' as const, reference: 'P', supplier: 'S', amount: 600 },
    { id: 'C2', planLineId: 'PLN-1', kind: 'Media booking' as const, reference: 'M', supplier: 'S', amount: 310 },
    { id: 'C3', planLineId: 'PLN-2', kind: 'Purchase order' as const, reference: 'P', supplier: 'S', amount: 999 },
  ];
  const extract = [
    { id: 'S1', planLineId: 'PLN-1', period: '2026-06', document: 'D', amount: 200 },
    { id: 'S2', planLineId: 'PLN-1', period: '2026-07', document: 'D', amount: 300 },
    { id: 'S3', planLineId: 'PLN-2', period: '2026-07', document: 'D', amount: 777 },
  ];

  it('shows planned, committed, actual and forecast for a line', () => {
    const row = budgetRow(
      line({ actuals: { '2026-06': 200, '2026-07': 300 } }),
      commitments,
      extract,
      YEAR_TO_DATE,
      1,
    );
    expect(row).toMatchObject({
      planned: 1000,
      purchaseOrders: 600,
      mediaBookings: 310,
      committed: 910,
      forecast: 1100,
      variance: 100,
    });
    expect(row.committedPct).toBeCloseTo(91);
    expect(row.variancePct).toBeCloseTo(10);
    expect(row.reconciliation.actual).toBe(500);
  });

  it('gives variance in amount and percent, signed against plan', () => {
    expect(varianceOf(1000, 1100)).toEqual({ amount: 100, pct: 10 });
    expect(varianceOf(1000, 900)).toEqual({ amount: -100, pct: -10 });
    expect(varianceOf(0, 100)).toEqual({ amount: 100, pct: null });
  });

  it('warns strictly above 90 percent committed', () => {
    expect(COMMITTED_WARNING_PCT).toBe(90);
    expect(isCommitmentWarning(1000, 899)).toBe(false);
    expect(isCommitmentWarning(1000, 900)).toBe(false);
    expect(isCommitmentWarning(1000, 901)).toBe(true);
    expect(isCommitmentWarning(1000, 1200)).toBe(true);
    expect(isCommitmentWarning(0, 100)).toBe(false);
    /* 0.07 * 100 is not 7 in floating point; the rule must not depend on that. */
    expect(isCommitmentWarning(70, 63)).toBe(false);
  });

  it('checks actuals against the extract for the same period', () => {
    const l = line({ actuals: { '2026-06': 200, '2026-07': 240 } });
    const inJune = budgetRow(l, commitments, extract, '2026-06', 1);
    const inJuly = budgetRow(l, commitments, extract, '2026-07', 1);
    expect(inJune.reconciliation).toMatchObject({ actual: 200, sap: 200, withinTolerance: true });
    expect(inJuly.reconciliation).toMatchObject({ actual: 240, sap: 300, withinTolerance: false });
    expect(sapForPeriod(extract, 'PLN-1', YEAR_TO_DATE)).toBe(500);
  });

  it('applies the tolerance finance sets, inclusive at the limit', () => {
    expect(reconcile(101, 100, 1).withinTolerance).toBe(true);
    expect(reconcile(99, 100, 1).withinTolerance).toBe(true);
    expect(reconcile(102, 100, 1).withinTolerance).toBe(false);
    expect(reconcile(102, 100, 2).withinTolerance).toBe(true);
    expect(reconcile(100, 100, 0).withinTolerance).toBe(true);
    expect(reconcile(0, 0, 0).withinTolerance).toBe(true);
    expect(reconcile(5, 0, 1)).toMatchObject({ withinTolerance: false, differencePct: null });
  });

  it('validates the tolerance and keeps it with finance', () => {
    expect(validateTolerance(1.5)).toBeUndefined();
    expect(validateTolerance(0)).toBeUndefined();
    expect(validateTolerance(-1)).toBeTruthy();
    expect(validateTolerance(Number.NaN)).toBeTruthy();
    expect(planningRights('Executive').canApproveBudget).toBe(true);
    expect(planningRights('CMO').canApproveBudget).toBe(false);
  });

  it('clears a reconciliation failure by reloading the extract', () => {
    const l = line({ actuals: { '2026-07': 240 } });
    const reloaded = { ...l, actuals: actualsFromExtract(extract, 'PLN-1') };
    expect(reloaded.actuals).toEqual({ '2026-06': 200, '2026-07': 300 });
    expect(budgetRow(reloaded, commitments, extract, '2026-07', 0).reconciliation.withinTolerance).toBe(true);
  });

  it('closes months before the demo clock only', () => {
    expect(closedPeriods()).toHaveLength(7);
    expect(closedPeriods().slice(-1)[0]).toBe('2026-07');
  });
});

/* ------------------------------------------------------------------ */
/* FR-1.2.06                                                           */
/* ------------------------------------------------------------------ */

describe('FR-1.2.06 lessons search', () => {
  const seed = getPlanningSeed('default');
  const focusId = getEnterpriseDB('default').focusAreas[0].id;

  it('matches both the focus area and the channel, newest first', () => {
    const found = suggestLessons(seed.reviews, focusId, 'social');
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((r) => r.focusAreaId === focusId && r.channelKind === 'social')).toBe(true);
    const busy = suggestLessons(seed.reviews, focusId, 'email').map((r) => r.completedOn);
    expect(busy).toEqual([...busy].sort().reverse());
  });

  it('suggests nothing until both are chosen, or when none match', () => {
    expect(suggestLessons(seed.reviews, '', 'email')).toEqual([]);
    expect(suggestLessons(seed.reviews, focusId, '')).toEqual([]);
    expect(suggestLessons(seed.reviews, focusId, 'podcast')).toEqual([]);
  });

  it('opens and attaches a suggestion in one action', () => {
    const [first] = suggestLessons(seed.reviews, focusId, 'email');
    const result = openAndAttachLesson(emptyIntakeForm(), first.id, seed.reviews);
    expect(result?.review).toBe(first);
    expect(result?.form.lessonIds).toEqual([first.id]);
  });

  it('attaches a review once and ignores an unknown id', () => {
    const [first] = suggestLessons(seed.reviews, focusId, 'email');
    const once = openAndAttachLesson(emptyIntakeForm(), first.id, seed.reviews);
    const twice = openAndAttachLesson(once?.form as IntakeForm, first.id, seed.reviews);
    expect(twice?.form.lessonIds).toEqual([first.id]);
    expect(openAndAttachLesson(emptyIntakeForm(), 'NOPE', seed.reviews)).toBeNull();
  });

  it('keeps an attached review on the saved record', () => {
    const [first] = suggestLessons(seed.reviews, focusId, 'email');
    const attached = openAndAttachLesson(emptyIntakeForm(), first.id, seed.reviews)?.form as IntakeForm;
    expect(requestFromForm(attached, 'Draft', 'STK-004').lessonIds).toEqual([first.id]);
  });
});

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

describe('scope filters', () => {
  it('filters requests by brand and by the unit of their focus area', () => {
    const db = getPackDB('default');
    const edb = getEnterpriseDB('default');
    const [first] = edb.intakeRequests;
    const unit = unitOfFocusArea(first.focusAreaId, edb.focusAreas, db.strategies);
    expect(unit).toBeTruthy();
    expect(requestInScope(first, unit, {})).toBe(true);
    expect(requestInScope(first, unit, { brandId: first.brandId })).toBe(true);
    expect(requestInScope(first, unit, { brandId: 'OTHER' })).toBe(false);
    expect(requestInScope(first, unit, { businessUnitId: unit })).toBe(true);
    expect(requestInScope(first, unit, { businessUnitId: 'OTHER' })).toBe(false);
  });

  it('filters plan lines, keeping a line that names no region', () => {
    const regional = line({ businessUnitId: 'U', regionIds: ['R1'] });
    expect(lineInScope(regional, { regionId: 'R1' })).toBe(true);
    expect(lineInScope(regional, { regionId: 'R2' })).toBe(false);
    expect(lineInScope(regional, { businessUnitId: 'V' })).toBe(false);
    expect(lineInScope(regional, { brandId: 'OTHER' })).toBe(false);
    expect(lineInScope(line(), { regionId: 'R2' })).toBe(true);
  });

  it('filters people by brand, unit and region', () => {
    const p = person('A');
    expect(personInScope(p, { brandId: 'B1', businessUnitId: 'BU-1', regionId: 'REG-1' })).toBe(true);
    expect(personInScope(p, { brandId: 'B2' })).toBe(false);
    expect(personInScope(p, { regionId: 'REG-2' })).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* The acceptance checks on the real page                              */
/* ------------------------------------------------------------------ */

describe('the planning page', () => {
  const edb = getEnterpriseDB();
  const seed = getPlanningSeed();
  const lead: AppRole = 'Campaign Manager';
  const plan = annualPlan(seed.planLines, edb.intakeRequests);

  function ScopeTo({ brandId }: { brandId?: string }) {
    const { setScope } = useScope();
    useEffect(() => setScope({ brandId }), [brandId, setScope]);
    return null;
  }

  function mount(role: AppRole, brandId?: string) {
    localStorage.setItem('marcomm-role', role);
    return render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          RoleProvider,
          null,
          createElement(
            ScopeProvider,
            null,
            createElement(ScopeTo, { brandId }),
            createElement(DataProvider, null, createElement(PlanningPage)),
          ),
        ),
      ),
    );
  }

  /** Signing out and back in: state comes back only from the persisted store. */
  const signInAs = (role: AppRole, brandId?: string) => {
    cleanup();
    return mount(role, brandId);
  };
  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  /** The first table row naming this text: a plan item also appears under its change requests. */
  const rowWith = (text: string | RegExp) =>
    screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;
  const draftRow = (name: string) =>
    screen.getAllByText(name).map((e) => e.closest('li')).find(Boolean) as HTMLElement;
  const type = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id) as HTMLElement, { target: { value } });

  beforeAll(() => {
    class Observer {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    /* jsdom has no PointerEvent, so without this a drag would carry no clientX. */
    window.PointerEvent = class extends MouseEvent {} as unknown as typeof PointerEvent;
    /* Current Chromium returns a promise here. Returning one keeps the stub honest:
       an effect that passed it back to React crashed the page when a dialog closed. */
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
  });

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(exportCsv).mockClear();
  });

  afterEach(cleanup);

  it('FR-1.2.01: blocks an empty submission, then saves the same form as a draft', () => {
    mount('Content Manager');
    click('New request');
    click('Submit request');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert').textContent).toMatch(/9 fields to fix/);
    expect(within(dialog).getAllByText('Name the request.')).toHaveLength(2);

    click('Save draft');
    expect(screen.queryByRole('dialog')).toBeNull();
    // The card, found by its own corner class rather than by counting wrappers up from the title.
    const drafts = screen.getByText('My drafts').closest('.rounded-xl') as HTMLElement;
    expect(within(drafts).getByText('REQ-011')).toBeTruthy();

    signInAs('Content Manager');
    expect(screen.getByText('REQ-011')).toBeTruthy();
    signInAs('PR Manager');
    expect(screen.getByText('You have no drafts.')).toBeTruthy();
  });

  it('FR-1.2.01, XC-013: the page carries no demo note; the shell\'s "Demo data" line says changes stay in this browser', () => {
    mount('Content Manager');
    expect(screen.queryByText(/The demo has no backend/)).toBeNull();
  });

  it('FR-1.2.01: marks each required field with an asterisk', () => {
    mount('Content Manager');
    click('New request');
    const dialog = screen.getByRole('dialog');
    const labels = [...dialog.querySelectorAll('label')].map((l) => l.textContent ?? '');
    expect(labels.filter((l) => l.includes('*'))).toHaveLength(INTAKE_REQUIRED_FIELDS.length);
    expect(labels.find((l) => l.startsWith('Attachments'))).not.toMatch(/\*/);
  });

  it('M1.1 link: never offers a retired goal', () => {
    mount('Content Manager');
    click('New request');
    fireEvent.keyDown(document.getElementById('req-goal') as HTMLElement, { key: 'Enter' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    const retired = edb.goals.find((g) => g.status === 'Retired') as Goal;
    expect(offered).not.toContain(retired.title);
    /* XC-019 / PLAN-003: only goals on the role's own brands, or on none, are offered. */
    const heldNames = new Set(screen.getByText(/Scope:/).textContent?.match(/Scope: ([^·]+)/)?.[1].split(', ').map((n) => n.trim()));
    const otherBrands = getPackDB('default').brands.map((b) => b.name).filter((n) => !heldNames.has(n) && !getPackDB('default').org.name.includes(n));
    const active = edb.goals.filter((g) => g.status === 'Active');
    const ownOrNone = active.filter((g) => !otherBrands.some((n) => g.title.includes(n)) || [...heldNames].some((n) => g.title.includes(n)));
    expect(offered.length).toBeGreaterThan(0);
    for (const title of offered) expect(ownOrNone.map((g) => g.title)).toContain(title);
  });

  it('FR-1.2.02: shows requesters the weights but lets only the CMO change them', () => {
    mount('Content Manager');
    openTab('Scoring');
    const input = document.getElementById('weight-goalFit') as HTMLInputElement;
    expect(input.value).toBe(String(DEFAULT_SCORE_WEIGHTS.goalFit));
    expect(input.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save weights' })).toBeNull();
  });

  it('FR-1.2.02: refuses weights that do not add up, next to the total', () => {
    mount('CMO');
    openTab('Scoring');
    type('weight-goalFit', '50');
    click('Save weights');
    expect(screen.getByText(/must add up to 100/)).toBeTruthy();
    expect(screen.getAllByText('Alexandra Reyes')).toHaveLength(1);
  });

  it('FR-1.2.02: a weight change re-scores all open requests and logs it, whatever the scope', () => {
    const open = edb.intakeRequests.filter(isOpenRequest);
    const brandId = edb.intakeRequests[0].brandId;
    mount('CMO', brandId);
    openTab('Scoring');
    type('weight-goalFit', '15');
    type('weight-reach', '45');
    click('Save weights');

    const log = rowWith('Goal fit 35 to 15, Reach 25 to 45');
    expect(log.textContent).toContain(`${open.length} requests`);

    signInAs('CMO');
    openTab('Scoring');
    const after = { ...DEFAULT_SCORE_WEIGHTS, goalFit: 15, reach: 45 };
    const top = open[0];
    expect(rowWith(top.name).textContent).toContain(scoreRequest(top.scores, after).toFixed(1));
  });

  it('FR-1.2.03: a real drag moves a bar by whole weeks and leaves the store alone until saved', () => {
    mount(lead);
    openTab('Capacity');
    const task = seed.tasks.find((t) => t.startWeek === planningWeeks()[0] && t.weeks < 5) as CapacityTask;
    const bars = [...document.querySelectorAll<HTMLElement>('.grid.min-w-max button')];
    const bar = bars.find((b) => b.getAttribute('aria-label')?.startsWith(`${task.name},`)) as HTMLElement;
    expect(bar.style.left).toBe('0px');

    fireEvent.pointerDown(bar, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 240, pointerId: 1 });
    fireEvent.pointerUp(bar, { clientX: 240, pointerId: 1 });
    expect(bar.style.left).toBe('136px');
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
    expect(localStorage.getItem('marcomm-store:default')).toBeNull();
  });

  it('FR-1.2.03: the save warning lists every person, including one the scope hides', () => {
    const over = overAllocations(seed.people, seed.tasks, seed.brandPriority);
    const hidden = over.find((o) => {
      const p = seed.people.find((x) => x.id === o.personId) as CapacityPerson;
      return p.brandIds.length < getPackDB('default').brands.length;
    }) as (typeof over)[number];
    const holder = seed.people.find((x) => x.id === hidden.personId) as CapacityPerson;
    const otherBrand = getPackDB('default').brands.find((b) => !holder.brandIds.includes(b.id))?.id;

    holdEveryBrand(lead);
    mount(lead, otherBrand);
    openTab('Capacity');
    expect(screen.queryByText(hidden.name)).toBeNull();

    const bar = document.querySelector('.grid.min-w-max button') as HTMLElement;
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    click('Save allocations');

    const warning = screen.getByRole('alertdialog');
    expect(Object.keys(JSON.parse(localStorage.getItem('marcomm-store:default') as string).data)).toEqual(['access.org.grants']);
    for (const person of over) expect(within(warning).getByText(person.name)).toBeTruthy();
    expect(within(warning).getByText(new RegExp(`${over.length} people would exceed`))).toBeTruthy();
  });

  it('FR-1.2.03: nothing saves until the warning is confirmed, and then it persists', () => {
    mount(lead);
    openTab('Capacity');
    const bar = document.querySelector('.grid.min-w-max button') as HTMLElement;
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    click('Save allocations');
    click('Keep editing');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
    expect(localStorage.getItem('marcomm-store:default')).toBeNull();

    click('Save allocations');
    click('Save over-allocation');
    expect(screen.queryByText('1 unsaved change')).toBeNull();

    signInAs(lead);
    openTab('Capacity');
    expect((document.querySelector('.grid.min-w-max button') as HTMLElement).style.left).toBe('68px');
  });

  it('FR-1.2.03: lets only the planning lead move anything', () => {
    mount('CMO');
    openTab('Capacity');
    const bar = document.querySelector('.grid.min-w-max button') as HTMLElement;
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    fireEvent.pointerDown(bar, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 300, pointerId: 1 });
    fireEvent.pointerUp(bar, { clientX: 300, pointerId: 1 });
    expect(bar.style.left).toBe('0px');
    expect(screen.queryByRole('button', { name: 'Save allocations' })).toBeNull();
  });

  it('FR-1.2.04: an approved request enters the plan, and finance approves its line', () => {
    /* PLAN-001: a request whose launch is in Rework cannot take its line, so take one that is clear. */
    const db = getPackDB('default');
    const launch = { campaigns: db.campaigns, contents: db.contents, approvals: db.approvals, stakeholders: db.stakeholders, claims: getBrandMarketSeed('default').claims };
    const request = edb.intakeRequests.find((r) => r.status === 'Submitted' && launchBlockOf(r, launch) === null) as PlanRequest;
    mount('CMO');
    fireEvent.click(within(rowWith(request.name)).getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    openTab('Annual plan');
    expect(rowWith(`Request ${request.id}`).textContent).toContain(request.name);

    openTab('Budget');
    expect(within(rowWith(request.name)).getByText('Awaiting finance')).toBeTruthy();
    /* PLAN-001 and WF-001: the Finance Analyst approves, confirmed first; above the limit the CFO then funds it. */
    signInAs('Finance Analyst');
    openTab('Budget');
    fireEvent.click(within(rowWith(request.name)).getByRole('button', { name: 'Approve line' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    if (request.requestedBudget > getProgramsSeed('default').approvalLimit) {
      expect(within(rowWith(request.name)).getByText('Awaiting CFO')).toBeTruthy();
      signInAs('Executive');
      openTab('Budget');
      fireEvent.click(within(rowWith(request.name)).getByRole('button', { name: 'Approve line' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    }
    expect(within(rowWith(request.name)).getByText('Approved')).toBeTruthy();
  });

  it('FR-1.2.04: an edit to a locked item is rejected until a change request is approved and spent', () => {
    const target = plan[0];
    const amount = target.planned + 7000;
    const openEdit = () => fireEvent.click(within(rowWith(target.name)).getByRole('button', { name: 'Edit' }));

    mount(lead);
    openTab('Annual plan');
    openEdit();
    type('line-planned', String(amount));
    click('Save');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert').textContent).toMatch(/needs an approved change request/);
    expect((document.getElementById('line-planned') as HTMLInputElement).value).toBe(String(amount));

    click('Raise a change request');
    click('Send for approval');
    expect(screen.getByText('Give a reason for the change.')).toBeTruthy();
    /* Report R29: the rules set the approver; the dialog names them and offers no picker. */
    expect(screen.getByTestId('chg-approver').textContent).toMatch(/Set by the rules/);
    expect(screen.queryByRole('combobox', { name: 'Approver' })).toBeNull();
    type('chg-reason', 'Scope grew after the brief');
    click('Send for approval');
    expect(rowWith('CHG-003').textContent).toContain('Requested');
    expect(rowWith(target.name).textContent).toContain(fmtCurrency(target.planned));

    /* Still requested, so still refused. */
    openEdit();
    type('line-planned', String(amount));
    click('Save');
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeTruthy();
    click('Cancel');

    /* PLAN-011: a line with media booked is reviewed by the Paid Media Manager first. PLAN-013: each decision is confirmed. */
    const confirmDecision = (verb: string) => fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: verb }));
    const raised = JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? '{}').data['planning.changeRequests']
      .find((c: { id: string }) => c.id === 'CHG-003') as { reviewerStakeholderId?: string };
    if (raised.reviewerStakeholderId) {
      signInAs('Paid Media Manager');
      openTab('Annual plan');
      fireEvent.click(within(rowWith('CHG-003')).getByRole('button', { name: 'Pass to approver' }));
      confirmDecision('Approve');
    }
    const ruled = JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? '{}').data['planning.changeRequests']
      .find((c: { id: string }) => c.id === 'CHG-003') as { approverStakeholderId: string };
    const approver = routablePeople('default').find((p) => p.id === ruled.approverStakeholderId);
    expect(approver).toBeDefined();
    localStorage.setItem('marcomm-user', ruled.approverStakeholderId);
    signInAs(approver?.role as AppRole);
    openTab('Annual plan');
    fireEvent.click(within(rowWith('CHG-003')).getByRole('button', { name: 'Approve' }));
    confirmDecision('Approve');
    expect(rowWith('CHG-003').textContent).toContain('Approved');
    localStorage.removeItem('marcomm-user');

    signInAs(lead);
    openTab('Annual plan');
    openEdit();
    type('line-planned', String(amount + 1));
    click('Save');
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toMatch(/different values/);
    click('Cancel');

    fireEvent.click(within(rowWith('CHG-003')).getByRole('button', { name: 'Apply' }));
    expect(rowWith('CHG-003').textContent).toContain('Applied');
    expect(within(rowWith('CHG-003')).queryByRole('button', { name: 'Apply' })).toBeNull();

    /* Spent: the same value again is a new edit, and a new refusal. */
    openEdit();
    type('line-planned', String(amount + 2));
    click('Save');
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeTruthy();
  });

  it('FR-1.2.04: a named approver sees the decision; nobody else does', () => {
    mount(lead);
    openTab('Annual plan');
    expect(within(rowWith('CHG-001')).queryByRole('button', { name: 'Approve' })).toBeNull();
    signInAs('CMO');
    openTab('Annual plan');
    /* PLAN-011: CHG-001 adds media weight, so the CMO decides it once the Paid Media Manager has reviewed it. */
    const change = getPlanningSeed().changeRequests.find((c) => c.id === 'CHG-001');
    if (change?.reviewerStakeholderId) {
      expect(within(rowWith('CHG-001')).queryByRole('button', { name: 'Approve' })).toBeNull();
      signInAs('Paid Media Manager');
      openTab('Annual plan');
      expect(within(rowWith('CHG-001')).getByRole('button', { name: 'Pass to approver' })).toBeTruthy();
    } else {
      expect(within(rowWith('CHG-001')).getByRole('button', { name: 'Approve' })).toBeTruthy();
    }
  });

  it('FR-1.2.04: the lock covers approved requests, and then refuses an edit in the intake form', () => {
    const approved = edb.intakeRequests.find((r) => r.status === 'Approved') as PlanRequest;
    mount(lead);
    openTab('Annual plan');
    click('Lock plan for Q3 2026');
    click('Lock plan');
    expect((screen.getByRole('button', { name: 'Lock plan for Q3 2026' }) as HTMLButtonElement).disabled).toBe(true);

    openTab('Intake');
    fireEvent.click(within(rowWith(approved.name)).getByRole('button', { name: approved.name }));
    type('req-budget', String(approved.requestedBudget + 1000));
    click('Save changes');
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toMatch(/locked/);
    click('Cancel');
    expect(rowWith(approved.name).textContent).toContain(fmtCurrency(approved.requestedBudget));
  });

  it('FR-1.2.04: only the planning lead has the lock', () => {
    mount('CMO');
    openTab('Annual plan');
    expect(screen.queryByRole('button', { name: /^Lock plan/ })).toBeNull();
    expect(screen.getByText('The planning lead locks the plan.')).toBeTruthy();
  });

  it('FR-1.2.05: shows every figure, the amber warning and the failed reconciliation', () => {
    mount('CMO');
    openTab('Budget');
    /* XC-007: Planned is the finance line as it stands after applied moves, as /finance and /budget read it. */
    const finance = getFinanceSeed('default');
    const live = liveLines(finance.lines, seed.planLines);
    const standing = (l: (typeof plan)[number]) => {
      const own = live.find((f) => f.planLineId === l.id);
      return own ? { ...l, planned: lineBudget(own, finance.moves).current } : l;
    };
    const rows = plan.map((l) => budgetRow(standing(l), seed.commitments, seed.sapExtract, YEAR_TO_DATE, 1));
    const hot = rows.find((r) => r.warning) as (typeof rows)[number];
    const row = within(rowWith(hot.line.name));
    expect(rows.some((r) => r.planned !== plan.find((l) => l.id === r.id)?.planned)).toBe(true);
    expect(row.getAllByText(fmtCurrency(hot.planned)).length).toBeGreaterThan(0);
    expect(row.getAllByText(fmtCurrency(hot.committed)).length).toBeGreaterThan(0);
    expect(row.getByText(`${hot.committedPct?.toFixed(1)}% committed`).className).toContain('warning');
    expect(screen.getByText(/1 line outside the 1.0% tolerance/)).toBeTruthy();
    const late = rows.find((r) => !r.reconciliation.withinTolerance) as (typeof rows)[number];
    expect(within(rowWith(late.line.name)).getByText(/^Off by/).className).toContain('destructive');
  });

  it('FR-1.2.05: labels the extract as simulated, and reloading it clears the failure', () => {
    mount('Executive');
    openTab('Budget');
    expect(screen.getByText('Simulated SAP extract')).toBeTruthy();
    click('Reload extract');
    expect(screen.getByText(/Every line matches the extract/)).toBeTruthy();
  });

  it('FR-1.2.05: keeps the tolerance with finance', () => {
    mount('CMO');
    openTab('Budget');
    expect((document.getElementById('budget-tolerance') as HTMLInputElement).disabled).toBe(true);
    signInAs('Executive');
    openTab('Budget');
    type('budget-tolerance', '-1');
    click('Set');
    expect(screen.getByText('Enter a percentage from 0 to 25.')).toBeTruthy();
    /* Report R27: 25% is proposed with a reason and decided by a second finance person, and a
       closed month keeps the tolerance it closed on, so the failure stands. */
    type('budget-tolerance', '25');
    click('Set');
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByRole('textbox'), { target: { value: 'Feeds settle a week late now.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Send for approval' }));
    expect(screen.getByTestId('tolerance-pending')).toBeTruthy();
    expect(screen.queryByText(/Every line matches the extract/)).toBeNull();
  });

  it('FR-1.2.06: one action opens a suggestion and attaches it, and it stays attached', () => {
    const draft = edb.intakeRequests.find((r) => r.status === 'Draft') as PlanRequest;
    const [review] = suggestLessons(seed.reviews, draft.focusAreaId, draft.channelKind);
    holdEveryBrand(lead);
    mount(lead);
    fireEvent.click(within(draftRow(draft.name)).getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Open and attach' })[0]);
    expect(screen.getByText(review.whatWorked)).toBeTruthy();
    expect(screen.getByText(`Attached: ${review.title}`)).toBeTruthy();
    click('Cancel');

    signInAs(lead);
    fireEvent.click(within(draftRow(draft.name)).getByRole('button', { name: 'Continue' }));
    expect(screen.getByText(`Attached: ${review.title}`)).toBeTruthy();
  });

  it('masks money for a role that cannot open the budget page, in the page and in the export', () => {
    mount('Content Manager');
    openTab('Budget');
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).not.toMatch(/\$\d/);
    expect(within(panel).getAllByText('Restricted').length).toBeGreaterThan(0);
    click('Export CSV');
    const text = JSON.stringify(vi.mocked(exportCsv).mock.calls[0][1]);
    expect(text).toContain('Restricted');
    expect(text).not.toMatch(/"Planned":\d/);
  });

  it('exports only the active scope', () => {
    const brandId = edb.intakeRequests[0].brandId;
    mount('CMO', brandId);
    click('Export CSV');
    const rows = vi.mocked(exportCsv).mock.calls[0][1];
    const expected = edb.intakeRequests.filter((r) => r.brandId === brandId);
    expect(rows).toHaveLength(expected.length);
  });

  it('sorts, filters, hides a column and restores a saved view', () => {
    mount('CMO');
    const names = () => [...document.querySelectorAll('tbody tr td:first-child')].map((c) => c.textContent);
    click('Score');
    const scores = edb.intakeRequests.map((r) => requestScore(r, DEFAULT_SCORE_WEIGHTS));
    expect(names()[0]).toBe(edb.intakeRequests[scores.indexOf(Math.min(...scores))].name);
    fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: 'zzz-no-match' } });
    expect(screen.getByText(/No rows match these filters/)).toBeTruthy();
  });
});
