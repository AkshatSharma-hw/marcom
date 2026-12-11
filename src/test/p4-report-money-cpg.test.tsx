/**
 * Testing report of 7 December, priority 2 (re-approval and limits) on Meridian (cpg):
 * R01, R02, R22, R23, R25, R26, R27, R28, R32, R33, R68 and N2. Each test performs the
 * report's "How to reproduce" as the named identity where the page allows it, and asserts the
 * corrected behaviour; the rule underneath is asserted too, so a bypass through another page
 * meets the same refusal.
 */

import { createElement as h } from 'react';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { getAdtechSeed, paceReading, type MediaLine } from '@/data/enterprise/adtech';
import {
  ADJUSTMENT_LIMIT_PCT, adjustmentBound, confirmAdjustmentRefusal, figureBlockers, figureFromAdjustment, getAttributionSeed,
  validateAdjustment, ANALYTICS_DIRECTOR_ROLE,
} from '@/data/enterprise/attribution';
import { decideReforecast, decideReforecastRequest, REFORECAST_LIMIT_PCT } from '@/data/enterprise/budgetBook';
import { confirmReviewBlockers, reconciliationRows, reviewBlockers, type ReconciliationReview, type SalesFact } from '@/data/enterprise/commerce';
import { MAX_SAMPLE_PER_CONCEPT, emptyTestDraft, sampleOf, validateTestDraft } from '@/data/enterprise/creative';
import {
  getFinanceSeed, liveLines, moveFromDraft, moveVerdict, planningRevenue, revenueTotalChange, standingTotal,
  type BudgetLine, type BudgetMove, type SpendSources, type TotalChange,
} from '@/data/enterprise/finance';
import {
  REAPPROVAL_REFUSAL, approverCandidates, decideChangeRequest, decideRequest, decideToleranceChange, getPlanningSeed, guardPlanEdit,
  proposeToleranceChange, toleranceFor, validateIntakeSubmission, YEAR_TO_DATE, type ChangeRequest, type PlanRequest, type PlanningSettings,
} from '@/data/enterprise/planning';
import { approvalsRequired, getProgramsSeed, relatedAllocationTotal, type PoolEntry } from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import type { Budget, Campaign } from '@/data/types';
import { AMOUNT_CEILING_USD, CMO_APPROVAL_THRESHOLD_USD, amountProblem, heldFromAmountText, isRealIsoDate, shownAmountText } from '@/lib/approvalLimits';
import { cancelNeedsApproval, decideCampaignChange, splitCampaignEdit } from '@/lib/campaignChange';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency } from '@/lib/format';
import type { AppRole } from '@/lib/rbac';
import BudgetPage from '@/pages/BudgetPage';
import CampaignDetail from '@/pages/CampaignDetail';
import { budgetFieldText, draftFromCampaign, heldBudgetOf, validateCampaignDraft } from '@/lib/campaignRules';
import FinancePage from '@/pages/FinancePage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const planning = getPlanningSeed(PACK);
const finance = getFinanceSeed(PACK);
const AT = '2026-10-31T23:59:59Z';

const CMO_ID = 'STK-001';
const CEO_ID = 'STK-005';
const CAMPAIGN_MANAGER = 'STK-007';
const FINANCE_ANALYST = 'STK-G06';
const RETAIL_MANAGER_INDIA = 'STK-O04';

const signInAs = (role: AppRole, personId: string): AppRole => {
  localStorage.setItem('marcomm-user', personId);
  return role;
};
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id) as HTMLElement, { target: { value } });
const rowWith = (text: string | RegExp) => screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;
const confirmDialog = () => screen.getByTestId('decision-confirm');
const confirmWith = (verb: string, reason?: string) => {
  const dialog = confirmDialog();
  if (reason !== undefined) fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: verb }));
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* R01 and N2: an approved request or funded line goes back for approval */
/* ------------------------------------------------------------------ */

describe('R01: approved plan money is re-approved on change', () => {
  const approved = edb.intakeRequests.find((r) => r.id === 'REQ-006') as PlanRequest;

  it('R01: runs on Meridian with an approved, unlocked request', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(approved).toMatchObject({ status: 'Approved', locked: false });
  });

  it('R01: as Regional Retail Manager, India, raising an approved request is refused and offered as a change request; the approved figure stands', () => {
    mountPage(PlanningPage, '/planning', signInAs('Regional Retail Manager', RETAIL_MANAGER_INDIA));
    openTab('Intake');
    fireEvent.click(within(rowWith(approved.name)).getByRole('button', { name: approved.name }));
    /* N2: the field reads the amount in euros, as the line does, and names the currency. */
    const field = document.getElementById('req-budget') as HTMLInputElement;
    expect(field.value).toBe(shownAmountText(approved.requestedBudget));
    expect(screen.getByText('Requested budget (€)')).toBeTruthy();
    type('req-budget', '150000');
    click('Save changes');
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toContain(REAPPROVAL_REFUSAL);
    const stored = storedRows<PlanRequest>('intakeRequests').find((r) => r.id === approved.id);
    expect(stored?.requestedBudget ?? approved.requestedBudget).toBe(approved.requestedBudget);
    expect(stored?.status ?? approved.status).toBe('Approved');
    /* The refusal offers the change request; raised, the item reads "Re-approval needed" at its approved figure. */
    click('Raise a change request');
    type('chg-reason', 'Festive demand in India is higher than planned.');
    /* Report R29: the rules set the approver (nobody picks one). This change stays under the CMO
       threshold, so it goes to the brand's Brand Manager, never to the requester. */
    expect(screen.getByRole('dialog').textContent).toMatch(/Brand Manager, Beauty & Personal Care, Brand Manager\. Set by the rules/);
    click('Send for approval');
    const raised = storedRows<ChangeRequest>('planning.changeRequests').find((c) => c.targetId === approved.id);
    expect(raised).toMatchObject({ status: 'Requested', requesterStakeholderId: RETAIL_MANAGER_INDIA });
    expect(raised?.approverStakeholderId).toBeTruthy();
    expect(raised?.approverStakeholderId).not.toBe(RETAIL_MANAGER_INDIA);
    openTab('Annual plan');
    expect(within(rowWith(approved.name)).getByText('Re-approval needed')).toBeTruthy();
    expect(within(rowWith(approved.name)).getByText(fmtCurrency(approved.requestedBudget))).toBeTruthy();
  });

  it('R01: a billion-scale amount is refused outright (ceiling), not saved', () => {
    mountPage(PlanningPage, '/planning', signInAs('Regional Retail Manager', RETAIL_MANAGER_INDIA));
    openTab('Intake');
    fireEvent.click(within(rowWith(approved.name)).getByRole('button', { name: approved.name }));
    type('req-budget', '9999999');
    click('Save changes');
    expect(screen.getByRole('dialog').textContent).toMatch(/No single amount above/);
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === approved.id)?.requestedBudget ?? approved.requestedBudget).toBe(approved.requestedBudget);
  });

  it('R01: the same guard holds every path: Annual plan line edits, change approvals above the CMO threshold, and the apply step', () => {
    const target = { id: approved.id, locked: false, approved: true };
    expect(guardPlanEdit(target, { requestedBudget: 9_999_999 }, [])).toEqual({ ok: false, error: REAPPROVAL_REFUSAL });
    expect(guardPlanEdit(target, { name: 'Renamed' }, [])).toEqual({ ok: true });
    /* A funded campaign line is the same: PLN-001 is funded. */
    const funded = planning.planLines.find((l) => l.id === 'PLN-001');
    expect(funded?.budgetApproved).toBe(true);
    /* Above the CMO threshold only the CMO is offered and only the CMO (or the Chief Executive) may approve. */
    const above = CMO_APPROVAL_THRESHOLD_USD + 50_000;
    const offered = approverCandidates(db.stakeholders, RETAIL_MANAGER_INDIA, above).map((s) => s.role);
    expect([...new Set(offered)]).toEqual(['CMO']);
    const change = {
      id: 'CHG-900', targetKind: 'request', targetId: approved.id, targetName: approved.name, patch: { requestedBudget: above },
      before: { requestedBudget: approved.requestedBudget }, reason: 'Scope grew', requesterStakeholderId: RETAIL_MANAGER_INDIA,
      approverStakeholderId: FINANCE_ANALYST, status: 'Requested', raisedAt: AT,
    } as ChangeRequest;
    expect(decideChangeRequest(change, 'Approved', FINANCE_ANALYST, '', 'Finance Analyst')).toMatchObject({ ok: false, error: expect.stringMatching(/CMO/) });
    /* The CMO's own change goes to the Chief Executive. */
    expect([...new Set(approverCandidates(db.stakeholders, CMO_ID, above).map((s) => s.role))]).toEqual(['Executive']);
  });

  it('R01: as Campaign Manager, an Annual plan line cannot be cut below what is spent or committed on it', () => {
    const line = planning.planLines.find((l) => l.id === 'PLN-001');
    const committed = planning.commitments.filter((c) => c.planLineId === 'PLN-001').reduce((s, c) => s + c.amount, 0);
    expect(committed).toBeGreaterThan(0);
    mountPage(PlanningPage, '/planning', signInAs('Campaign Manager', CAMPAIGN_MANAGER));
    openTab('Annual plan');
    fireEvent.click(within(rowWith(line?.name as string)).getByRole('button', { name: 'Edit' }));
    type('line-planned', '1000');
    expect(screen.getByRole('dialog').textContent).toMatch(/already spent or committed on this line/);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('N2: plan amounts are typed in the company currency', () => {
  it('N2: the plan line edit field shows the line in euros with a label, and 30,000 typed is EUR 30,000', () => {
    const line = planning.planLines.find((l) => l.id === 'PLN-002');
    mountPage(PlanningPage, '/planning', signInAs('Campaign Manager', CAMPAIGN_MANAGER));
    openTab('Annual plan');
    fireEvent.click(within(rowWith(line?.name as string)).getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Planned (€)')).toBeTruthy();
    const field = document.getElementById('line-planned') as HTMLInputElement;
    expect(field.value).toBe(shownAmountText(line?.planned as number));
    expect(fmtCurrency(line?.planned as number)).toContain(Number(field.value).toLocaleString('en-GB', { maximumFractionDigits: 0 }));
    /* 30,000 typed in euros is held as 30,000 euros, never restated. */
    expect(fmtCurrency(heldFromAmountText('30000'))).toBe('€30,000');
    expect(heldFromAmountText('0x10')).toBeNaN();
    expect(heldFromAmountText('1e15')).toBeNaN();
  });
});

/* ------------------------------------------------------------------ */
/* R25: requests have a ceiling and a headroom check                   */
/* ------------------------------------------------------------------ */

describe('R25: request ceilings and headroom', () => {
  it('R25: a 1,000,000,000 request cannot be submitted, and the CMO cannot approve one above what the plan has left', () => {
    const base = edb.intakeRequests.find((r) => r.status === 'Submitted') as PlanRequest;
    const errors = validateIntakeSubmission(
      { id: base.id, name: base.name, brandId: base.brandId, focusAreaId: base.focusAreaId, goalId: base.goalId, outputType: base.outputType, channelKind: base.channelKind,
        requestedBudget: 1_000_000_000, ownerStakeholderId: base.ownerStakeholderId, requiredBy: '2027-03-01', attachments: [], lessonIds: [], personaIds: ['x'], scores: base.scores } as never,
      { focusAreas: edb.focusAreas, goals: edb.goals, modelOf: () => 'mixed', channelKindsOf: () => [base.channelKind] } as never,
    );
    expect(errors.requestedBudget).toMatch(/No single amount above/);
    const huge = { ...base, requestedBudget: 1_000_000_000 };
    expect(decideRequest(huge, 'Approved', planning.weights[0].weights, CMO_ID)).toMatchObject({ ok: false, error: expect.stringMatching(/No single amount/) });
    expect(decideRequest(base, 'Approved', planning.weights[0].weights, CMO_ID, undefined, '', { headroom: base.requestedBudget - 1, brandName: 'The annual plan' }))
      .toMatchObject({ ok: false, error: expect.stringMatching(/left to approve/) });
    expect(decideRequest(base, 'Approved', planning.weights[0].weights, CMO_ID, undefined, '', { headroom: base.requestedBudget })).toMatchObject({ ok: true });
  });

  it('R25: as CMO on the page, approving a request larger than the plan has left is refused and the request stays Submitted', () => {
    const big = { ...(edb.intakeRequests.find((r) => r.id === 'REQ-004') as PlanRequest), requestedBudget: 900_000 };
    storeRows('intakeRequests', edb.intakeRequests.map((r) => (r.id === big.id ? big : r)));
    mountPage(PlanningPage, '/planning', signInAs('CMO', CMO_ID));
    fireEvent.click(within(rowWith(big.name)).getByRole('button', { name: 'Approve' }));
    confirmWith('Approve');
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === big.id)?.status).toBe('Submitted');
  });
});

/* ------------------------------------------------------------------ */
/* R27: a tolerance change has a reason, an approver, and is not backwards */
/* ------------------------------------------------------------------ */

describe('R27: reconciliation tolerance and gaps', () => {
  it('R27: as Chief Executive, setting the tolerance 1 to 20 asks for a reason and waits for a second finance approver; nothing changes meanwhile', () => {
    mountPage(PlanningPage, '/planning', signInAs('Executive', CEO_ID));
    openTab('Budget');
    type('budget-tolerance', '20');
    click('Set');
    confirmWith('Send for approval');
    expect(within(confirmDialog()).getByText(/Give a reason/)).toBeTruthy();
    confirmWith('Send for approval', 'Retailer feeds lag a full week at month end.');
    const settings = storedRows<PlanningSettings>('planning.settings')[0];
    expect(settings.tolerancePct).toBe(1);
    expect(settings.toleranceChanges?.[0]).toMatchObject({ pct: 20, status: 'Pending', requestedBy: CEO_ID });
    expect(screen.getByTestId('tolerance-pending').textContent).toMatch(/1.0% stands/);
    /* The proposer is not offered the decision. */
    expect(screen.queryByRole('button', { name: 'Approve tolerance' })).toBeNull();
  });

  it('R27: even once the Finance Analyst approves it, the closed months keep 1%, so the 16.1% gap still blocks the close-out', () => {
    const base: PlanningSettings = planning.settings[0];
    const proposed = proposeToleranceChange(base, 20, 'Retailer feeds lag a full week at month end.', CEO_ID);
    expect(proposed.ok).toBe(true);
    const pending = { ...base, ...(proposed.ok ? proposed.patch : {}) };
    expect(decideToleranceChange(pending, 'Approved', CEO_ID)).toMatchObject({ ok: false });
    const decided = decideToleranceChange(pending, 'Approved', FINANCE_ANALYST);
    expect(decided.ok).toBe(true);
    const after = { ...pending, ...(decided.ok ? decided.patch : {}) };
    expect(after.tolerancePct).toBe(20);
    expect(toleranceFor(after, YEAR_TO_DATE)).toBe(1);
    expect(toleranceFor(after, '2026-09')).toBe(1);
  });

  it('R27: closing a commerce gap above tolerance needs a second person: the reviewer cannot confirm their own review', () => {
    const facts = [
      { id: 'F1', brandId: 'BRD-001', source: 'Bazaar Square', channel: 'Retailer', regionId: 'REG-IN', weekStart: '2026-10-19', currency: 'EUR', productId: 'P1', warehouseAmount: 1000, reportedAmount: 1161 },
    ] as unknown as SalesFact[];
    const [flagged] = reconciliationRows(facts, []);
    expect(flagged.state).toBe('Flagged for review');
    const review = { id: 'CRR-1', rowId: flagged.id, brandId: 'BRD-001', outcome: 'Accepted as a timing difference', note: 'Late feed', reviewerStakeholderId: CAMPAIGN_MANAGER, at: AT, difference: 161, differencePct: 16.1 } as ReconciliationReview;
    const [reviewed] = reconciliationRows(facts, [review]);
    expect(reviewed.state).toBe('Flagged for review');
    expect(reviewBlockers('Campaign Manager', ['BRD-001'], reviewed)[0]).toMatch(/second person/);
    expect(confirmReviewBlockers('Campaign Manager', CAMPAIGN_MANAGER, reviewed)[0]).toBeTruthy();
    expect(confirmReviewBlockers('CMO', CMO_ID, reviewed)).toEqual([]);
    const [closed] = reconciliationRows(facts, [{ ...review, confirmedByStakeholderId: CMO_ID }]);
    expect(closed.state).toBe('Reviewed');
  });
});

/* ------------------------------------------------------------------ */
/* R02 and R28: campaign budgets, dates and cancellation                */
/* ------------------------------------------------------------------ */

const CampaignPages = () => h(Routes, null, h(Route, { path: '/campaigns/:id', element: h(CampaignDetail) }));
const mountCampaign = (id: string, role: AppRole, personId: string) => mountPage(CampaignPages, `/campaigns/${id}`, signInAs(role, personId));
const storedCampaign = (id: string) => storedRows<Campaign>('campaigns').find((c) => c.id === id);
const seededCampaign = (id: string) => db.campaigns.find((c) => c.id === id) as Campaign;

describe('R02: approved campaign money and dates go back for approval', () => {
  it('R02: as Campaign Manager, raising approved CMP-008 tenfold is held for the CMO; the approved budget stands; the CMO then approves it', () => {
    const before = seededCampaign('CMP-008');
    expect(before.status).toBe('Approved');
    mountCampaign('CMP-008', 'Campaign Manager', CAMPAIGN_MANAGER);
    click(/^Edit$/);
    /* The field is typed in the display currency (euros on Meridian) and held in USD. */
    const tenfold = budgetFieldText(before.budgetAllocation * 10);
    const raised = heldBudgetOf({ budget: tenfold }) as number;
    type('campaign-edit-budget', tenfold);
    click('Save changes');
    const held = storedCampaign('CMP-008');
    expect(held?.budgetAllocation).toBe(before.budgetAllocation);
    expect(held?.status).toBe('Approved');
    expect(held?.pendingChange).toMatchObject({ values: { budgetAllocation: raised }, approverRole: 'CMO', requestedBy: CAMPAIGN_MANAGER });
    expect(screen.getByTestId('campaign-reapproval').textContent).toMatch(/Re-approval needed/);
    /* The requester is not offered the decision. */
    expect(screen.queryByRole('button', { name: 'Approve change' })).toBeNull();
    cleanup();

    mountCampaign('CMP-008', 'CMO', CMO_ID);
    click('Approve change');
    confirmWith('Approve');
    expect(storedCampaign('CMP-008')).toMatchObject({ budgetAllocation: raised });
    expect(storedCampaign('CMP-008')?.pendingChange).toBeUndefined();
  });

  it('R02: dates on a live campaign are re-approved too, a 1e15 budget is not a number, and the rule refuses the requester deciding', () => {
    const live = seededCampaign('CMP-003');
    const split = splitCampaignEdit(live, { name: 'Renamed', endDate: '2027-06-30' }, { id: CAMPAIGN_MANAGER, role: 'Campaign Manager' }, AT);
    expect(split.direct).toEqual({ name: 'Renamed' });
    expect(split.pending?.values).toEqual({ endDate: '2027-06-30' });
    const withPending = { ...live, pendingChange: split.pending ?? undefined };
    expect(decideCampaignChange(withPending, 'Approved', { id: CAMPAIGN_MANAGER, role: 'CMO' }, '', AT)).toMatchObject({ ok: false });
    expect(decideCampaignChange(withPending, 'Approved', { id: CMO_ID, role: 'CMO' }, '', AT)).toMatchObject({ ok: true, patch: { endDate: '2027-06-30' } });

    mountCampaign('CMP-003', 'Campaign Manager', CAMPAIGN_MANAGER);
    click(/^Edit$/);
    type('campaign-edit-budget', '1e15');
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('R28: cancelling a live, funded campaign', () => {
  it('R28: as Campaign Manager, moving live CMP-001 to Cancelled asks for approval; on the CMO approving, spend is closed out and its media lines stop', async () => {
    const live = seededCampaign('CMP-001');
    expect(cancelNeedsApproval(live)).toBe(true);
    const lines = getAdtechSeed(PACK).lines.filter((l) => l.campaignId === 'CMP-001' && l.status === 'Active');
    expect(lines.length).toBeGreaterThan(0);
    mountCampaign('CMP-001', 'Campaign Manager', CAMPAIGN_MANAGER);
    fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
    const item = (await screen.findAllByRole('menuitem')).find((i) => i.textContent?.startsWith('Cancelled')) as HTMLElement;
    fireEvent.click(item);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'Retailer ended the multi-buy season early.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(storedCampaign('CMP-001')?.status ?? live.status).toBe('Live');
    expect(storedCampaign('CMP-001')?.pendingCancellation).toMatchObject({ approverRole: 'CMO', requestedBy: CAMPAIGN_MANAGER });
    cleanup();

    mountCampaign('CMP-001', 'CMO', CMO_ID);
    click('Approve cancellation');
    confirmWith('Approve');
    const after = storedCampaign('CMP-001');
    expect(after?.status).toBe('Cancelled');
    expect(after?.spendCloseOut).toMatchObject({ approvedBy: CMO_ID });
    const media = storedRows<MediaLine>('adtech.lines');
    for (const line of lines) expect(media.find((m) => m.id === line.id)).toMatchObject({ status: 'Paused', pauseReason: 'Campaign cancelled' });
  });
});

/* ------------------------------------------------------------------ */
/* R22 and R23: moves counted together; the approved total holds        */
/* ------------------------------------------------------------------ */

describe('R22: caps and CFO limits read related moves together', () => {
  const planLines = planning.planLines;
  const lines = liveLines(finance.lines, planLines);
  const sources = {
    planLines, commitments: planning.commitments, extract: planning.sapExtract, mediaLines: [], dailyFacts: [], invoices: [], reserveSpends: finance.reserveSpends,
    tolerancePct: 1, currencyOf: () => 'EUR',
  } as unknown as SpendSources;

  it('R22: as CMO, two moves between the same brands that each sit under the limit open the CFO gate on the second', () => {
    const approvedLines = lines.filter((l) => l.status === 'Approved');
    const pair = approvedLines.flatMap((a) => approvedLines.filter((b) => b.id !== a.id && b.brandId === a.brandId).map((b) => [a, b] as [BudgetLine, BudgetLine]))
      .find(([a, b]) => moveVerdict({ sourceLineId: a.id, targetLineId: b.id, amount: '1000', reason: 'x' }, { lines, moves: [], rules: finance.rules, sources }).gates.length === 0
        && !moveVerdict({ sourceLineId: a.id, targetLineId: b.id, amount: '1000', reason: 'x' }, { lines, moves: [], rules: finance.rules, sources }).errors.rule);
    expect(pair).toBeTruthy();
    const [source, target] = pair as [BudgetLine, BudgetLine];
    const first = moveVerdict({ sourceLineId: source.id, targetLineId: target.id, amount: '1000', reason: 'x' }, { lines, moves: [], rules: finance.rules, sources });
    const limit = first.rule?.limit as number;
    const part = String(Math.floor((limit * 0.6) / 1.071));
    const one = moveVerdict({ sourceLineId: source.id, targetLineId: target.id, amount: part, reason: 'Split one' }, { lines, moves: [], rules: finance.rules, sources });
    expect(one.gates).toEqual([]);
    const applied: BudgetMove = moveFromDraft({ sourceLineId: source.id, targetLineId: target.id, amount: part, reason: 'Split one' }, one, { id: 'MOV-900', lines, proposerId: CMO_ID });
    const two = moveVerdict({ sourceLineId: source.id, targetLineId: target.id, amount: part, reason: 'Split two' }, { lines, moves: [applied], rules: finance.rules, sources });
    expect(two.gates).toEqual(['CFO']);
    expect(two.related).toBeCloseTo(applied.amount);
  });

  it('R22: pool allocations on /programs count together too', () => {
    const limit = getProgramsSeed(PACK).approvalLimit;
    const entries = [{ id: 'MOV-901', kind: 'Allocation', sourceBrandId: 'BRD-001', targetBrandId: 'BRD-001', target: 'Test reserve', amount: limit * 0.6, reason: 'x', status: 'Approved', approvals: [], proposedOn: '2026-10-30', proposedByStakeholderId: CMO_ID }] as PoolEntry[];
    const related = relatedAllocationTotal(entries, { sourceBrandId: 'BRD-001', targetBrandId: 'BRD-001' }, '2026-10-31');
    expect(approvalsRequired({ amount: limit * 0.6 + related, sourceBrandId: 'BRD-001', targetBrandId: 'BRD-001' }, limit)).toEqual(['CFO']);
  });
});

describe('R23: a revenue import does not move the approved total', () => {
  it('R23: after the CMO imports a higher revenue target, /finance Total still reads the approved total and says the revenue moved; the import raises a change for the CFO', () => {
    const standing = standingTotal(edb.cascadeNodes, new Map(), finance.totalChanges);
    const brandNode = edb.cascadeNodes.find((n) => n.level === 'brand' && n.refId === 'BRD-005');
    expect(brandNode).toBeTruthy();
    const overrides = [{ id: brandNode?.id as string, target: (brandNode?.target ?? 0) + 30_000_000 }];
    storeRows('strategy.cascadeOverrides', overrides);
    const raised = revenueTotalChange({
      id: 'TCH-900', fiscalYear: finance.totalChanges[0].fiscalYear, changes: finance.totalChanges, standing,
      revenue: planningRevenue(edb.cascadeNodes, new Map(overrides.map((o) => [o.id, o.target]))), proposerId: CMO_ID, money: fmtCurrency,
    }) as TotalChange;
    expect(raised).toMatchObject({ status: 'In approval', fromPct: standing.pct, toPct: standing.pct });
    expect(standingTotal(edb.cascadeNodes, new Map(overrides.map((o) => [o.id, o.target])), finance.totalChanges).total).toBe(standing.total);
    /* Approved by the CFO, the total moves on the new revenue. */
    const approved = [...finance.totalChanges, { ...raised, status: 'Approved' as const }];
    expect(standingTotal(edb.cascadeNodes, new Map(), approved).total).toBeGreaterThan(standing.total);

    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO', CMO_ID));
    expect(screen.getByTestId('total-amount').textContent).toBe(fmtCurrency(standing.total));
    expect(screen.getByTestId('total-revenue-moved')).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* R26: reforecast limits, reason and a second approver                 */
/* ------------------------------------------------------------------ */

describe('R26: reforecasts', () => {
  const plan = { planned: 1_000_000, linesTotal: 1_000_000, committed: 400_000 };
  it('R26: as CMO, a reforecast to 1,000,000,000,000 is refused; one with no reason is refused; one beyond the limit waits on the CFO', () => {
    expect(decideReforecast({ role: 'CMO', plan, amount: 1e12, actorId: CMO_ID, at: AT, reason: 'Big launch year ahead.' })).toMatchObject({ ok: false, error: expect.stringMatching(/No single amount/) });
    expect(decideReforecast({ role: 'CMO', plan, amount: 1_050_000, actorId: CMO_ID, at: AT })).toMatchObject({ ok: false, error: expect.stringMatching(/reason/) });
    expect(decideReforecast({ role: 'CMO', plan, amount: 1_000, actorId: CMO_ID, at: AT, reason: 'Big cut this year.' })).toMatchObject({ ok: false, error: expect.stringMatching(/already committed/) });
    expect(decideReforecast({ role: 'CMO', plan, amount: 1_050_000, actorId: CMO_ID, at: AT, reason: 'Retailer promo season.' })).toMatchObject({ ok: true, pending: false });
    const beyond = decideReforecast({ role: 'CMO', plan, amount: 1_000_000 * (1 + (REFORECAST_LIMIT_PCT + 5) / 100), actorId: CMO_ID, at: AT, reason: 'Retailer promo season.' });
    expect(beyond).toMatchObject({ ok: true, pending: true });
    expect(beyond.ok && beyond.patch.amountPlanned).toBeFalsy();
    const request = beyond.ok ? beyond.patch.reforecastRequest : undefined;
    expect(request).toBeTruthy();
    if (!request) return;
    expect(decideReforecastRequest({ role: 'CMO', request, decision: 'Approved', actorId: CMO_ID, at: AT })).toMatchObject({ ok: false });
    expect(decideReforecastRequest({ role: 'Executive', request, decision: 'Approved', actorId: CEO_ID, at: AT })).toMatchObject({ ok: true });
    /* A role holding only some of the unit's brands is not offered it. */
    expect(decideReforecast({ role: 'CMO', plan, amount: 1_050_000, actorId: CMO_ID, at: AT, reason: 'Retailer promo season.', holdsUnit: false })).toMatchObject({ ok: false });
  });

  it('R26: on /budget the CMO reforecast asks for a reason first, and the plan holds while the CFO decides', async () => {
    mountPage(BudgetPage, '/budget', signInAs('CMO', CMO_ID));
    const button = (await screen.findAllByRole('button', { name: /Reforecast/ }))[0];
    fireEvent.click(button);
    const field = document.getElementById('reforecast-amount') as HTMLInputElement;
    const current = Number(field.value);
    fireEvent.change(field, { target: { value: String(Math.round(current * 1.5)) } });
    click(/Save reforecast/);
    confirmWith('Reforecast');
    expect(within(confirmDialog()).getByText(/Give a reason/)).toBeTruthy();
    confirmWith('Reforecast', 'Home Care relaunch needs more media.');
    const asked = storedRows<Budget>('budgets').find((b) => b.reforecastRequest);
    expect(asked?.reforecastRequest).toMatchObject({ reason: 'Home Care relaunch needs more media.', byStakeholderId: CMO_ID });
    expect(asked?.reforecast).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* R32, R33, R68                                                        */
/* ------------------------------------------------------------------ */

describe('R32: concept test sample size', () => {
  it('R32: as Brand Manager, Beauty & Personal Care, a sample of 10,000,000 per concept is refused before launch, at the rule the dialog and the write both read', () => {
    const draft = { ...emptyTestDraft(['C1', 'C2']), sampleSize: '10000000', targetSegmentId: 'SEG-1', personaId: 'P-1' };
    expect(validateTestDraft(draft).sampleSize).toMatch(/not launched here/);
    expect(validateTestDraft({ ...draft, sampleSize: String(MAX_SAMPLE_PER_CONCEPT) }).sampleSize).toBeUndefined();
    expect(sampleOf({ sampleSize: '0x10' })).toBe(0);
    expect(sampleOf({ sampleSize: '1e7' })).toBe(0);
  });
});

describe('R33: manual Judgement figures', () => {
  const seed = getAttributionSeed(PACK);
  const adjustment = seed.adjustments[0];
  const bound = adjustmentBound(adjustment.brandId, seed.runs);

  it('R33: as Campaign Manager, an Offline sales adjustment of -999,999,999 is refused, and no manual figure publishes without a second person', () => {
    expect(bound).not.toBeNull();
    expect(validateAdjustment({ title: 'Offline sales adjustment', value: '-999999999', label: 'Judgement', rationale: 'Store audit' }, bound).value)
      .toMatch(new RegExp(`${ADJUSTMENT_LIMIT_PCT}%`));
    const ctx = { role: 'Campaign Manager' as AppRole, tests: [], dictionary: [], runs: seed.runs, publications: [] };
    const figure = figureFromAdjustment({ ...adjustment, value: -999_999_999, label: 'Judgement', rationale: 'Store audit' }, bound);
    expect(figureBlockers(figure, ctx).map((b) => b.field)).toEqual(expect.arrayContaining(['figure', 'confirmation']));
    const sound = figureFromAdjustment({ ...adjustment, label: 'Judgement', rationale: 'Store audit' }, bound);
    expect(figureBlockers(sound, ctx).map((b) => b.field)).toContain('confirmation');
    /* The one who entered it cannot confirm it; the analytics director can. */
    expect(confirmAdjustmentRefusal(adjustment, 'Campaign Manager', adjustment.enteredBy)).toMatch(/second person/);
    expect(confirmAdjustmentRefusal(adjustment, ANALYTICS_DIRECTOR_ROLE, adjustment.enteredBy === CMO_ID ? CEO_ID : CMO_ID)).toBeNull();
    const confirmed = figureFromAdjustment({ ...adjustment, label: 'Judgement', rationale: 'Store audit', confirmedBy: CMO_ID }, bound);
    expect(figureBlockers(confirmed, ctx).map((b) => b.field)).not.toContain('confirmation');
  });
});

describe('R68: zero-budget media spend', () => {
  it('R68: paceReading with spend 5,000 on a zero budget is flagged over pace, not "Not started"', () => {
    const line = { budget: 0, flightStart: '2026-10-01', flightEnd: '2026-10-31' };
    expect(paceReading(line, 5_000, '2026-10-20')).toMatchObject({ state: 'Over pace', flagged: true });
    expect(paceReading(line, 0, '2026-10-20')).toMatchObject({ state: 'Not started', flagged: false });
    /* A flight that ends before it starts never reads "On pace" with spend on it. */
    expect(paceReading({ budget: 1000, flightStart: '2026-10-31', flightEnd: '2026-10-01' }, 500, '2026-10-20')).toMatchObject({ state: 'Over pace', flagged: true });
    expect(Number.isFinite(paceReading({ budget: 1000, flightStart: '2026-10-31', flightEnd: '2026-10-01' }, 0, '2026-10-20').expected)).toBe(true);
  });
});

describe('Ceilings in one place', () => {
  it('reads one ceiling and one CMO threshold everywhere, and the medium edge cases: zero, a cent, a billion, NaN, Infinity and 30 February', () => {
    expect(AMOUNT_CEILING_USD).toBeGreaterThan(CMO_APPROVAL_THRESHOLD_USD);
    expect(amountProblem(0)).toMatch(/above zero/);
    expect(amountProblem(0, { allowZero: true })).toBeNull();
    expect(amountProblem(0.01)).toBeNull();
    expect(amountProblem(0.001)).toMatch(/cent/);
    expect(amountProblem(1_000_000_000)).toMatch(/No single amount/);
    expect(amountProblem(Number.NaN)).toMatch(/number/);
    expect(amountProblem(Number.POSITIVE_INFINITY)).toMatch(/number/);
    expect(isRealIsoDate('2026-02-30')).toBe(false);
    expect(isRealIsoDate('2026-02-28')).toBe(true);
    expect(validateCampaignDraft({ ...draftFromCampaign(seededCampaign('CMP-008')), endDate: '2027-02-30' })).toContain('End date must be a date (yyyy-mm-dd).');
  });
});
