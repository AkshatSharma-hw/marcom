/**
 * Decisions round on Meridian (cpg), finance: FIN-007 and FIN-008 (a plan line finance
 * returns goes back to the requester to edit and resubmit, with a reason; the requester is
 * told; resubmitted, it is back with finance) and BUDG-003 (kept: a one-brand Brand Manager
 * does not see the business-unit total).
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { FINANCE_COLLECTIONS, type BudgetLine } from '@/data/enterprise/finance';
import {
  PLAN_LINE_RETURNED_PREFIX, getPlanningSeed, planLineStatusText, planningRights, resubmitPlanLine, returnPlanLine,
  type PlanLine, type PlanRequest,
} from '@/data/enterprise/planning';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { fmtCurrency, fmtDate } from '@/lib/format';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import FinancePage from '@/pages/FinancePage';
import PlanningPage from '@/pages/PlanningPage';
import BudgetPage from '@/pages/BudgetPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const edb = getEnterpriseDB(PACK);
const planning = getPlanningSeed(PACK);
const people = routablePeople(PACK);
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;

const NAME = 'G4 Hearth Tea iced launch request';
const HEAD_OF_BRAND = idOf('Head of Brand, Meridian');
const ANALYST = idOf('Marketing Finance Analyst, Meridian');
const LINE_ID = 'PLN-REQ-011';
const HELD = 45_000;
const ON = fmtDate(DEMO_NOW_ISO);
const REASON = 'Split the retailer funding from the media line.';

const hearth = edb.intakeRequests.find((r) => r.id === 'REQ-001') as PlanRequest;
const submitted: PlanRequest = {
  ...hearth,
  id: 'REQ-011',
  name: NAME,
  status: 'Submitted',
  locked: false,
  requestedBudget: HELD,
  requiredBy: '2027-01-15',
  ownerStakeholderId: HEAD_OF_BRAND,
  requesterStakeholderId: HEAD_OF_BRAND,
  personaIds: planning.requestPersonas['REQ-001'],
  ideaId: undefined,
  leadReview: undefined,
  savedAt: DEMO_NOW_ISO,
};

const signInAs = (personId: string | null, role: AppRole) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const noticesTo = (prefix: string) => storedRows<Notification>('notifications').filter((n) => n.id.startsWith(prefix));
const financeRow = (id: string) =>
  screen.getAllByTestId('finance-lines-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const storedLine = () => storedRows<PlanLine>('planning.planLines').find((l) => l.id === LINE_ID) as PlanLine;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FIN-007 and FIN-008: the return rule', () => {
  const line: PlanLine = {
    id: LINE_ID, name: NAME, source: 'request', requestId: 'REQ-011', brandId: 'BRD-003', regionIds: [], fiscalYear: 'FY27',
    planned: HELD, forecast: HELD, actuals: {}, locked: false, budgetApproved: false,
  };
  const ctx = {
    requests: [submitted], people, actorId: ANALYST, actorName: 'Marketing Finance Analyst, Meridian', actorRole: 'Finance Analyst' as AppRole,
    rights: planningRights('Finance Analyst'), limit: 1_000_000,
  };

  it('needs a reason of 10 characters, and only the step holder returns', () => {
    expect(returnPlanLine(line, 'short', ctx)).toMatchObject({ ok: false, error: 'Give a reason of at least 10 characters.' });
    expect(returnPlanLine(line, REASON, { ...ctx, actorRole: 'Brand Manager', rights: planningRights('Brand Manager'), actorId: HEAD_OF_BRAND }))
      .toMatchObject({ ok: false });
  });

  it('records the reason, tells the requester, and the line reads "Returned to requester"', () => {
    const result = returnPlanLine(line, REASON, ctx);
    if (result.ok === false) throw new Error(result.error);
    expect(result.patch.financeReturn).toEqual({ by: ANALYST, at: DEMO_NOW_ISO, reason: REASON });
    expect(result.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([[
      HEAD_OF_BRAND,
      `Finance returned plan line ${NAME} (€42,017): ${REASON} Edit the request and resubmit it to finance. Returned by Marketing Finance Analyst, Meridian on ${ON}.`,
    ]]);
    expect(planLineStatusText({ ...line, ...result.patch }, ctx.limit)).toBe('Returned to requester');
    /* Returned, finance cannot approve it until the requester resubmits. */
    expect(returnPlanLine({ ...line, ...result.patch }, REASON, ctx)).toMatchObject({ ok: false, error: `Returned to the requester: ${REASON}` });
  });

  it('only the requester resubmits, and finance is told it came back', () => {
    const returned = { ...line, financeReturn: { by: ANALYST, at: DEMO_NOW_ISO, reason: REASON } };
    const money = { people, money: fmtCurrency, existingIds: new Set<string>() };
    expect(resubmitPlanLine(returned, submitted, ANALYST, 'Analyst', money)).toMatchObject({ ok: false, error: 'Only the requester resubmits a returned plan line.' });
    const back = resubmitPlanLine(returned, submitted, HEAD_OF_BRAND, 'Head of Brand, Meridian', money);
    if (back.ok === false) throw new Error(back.error);
    expect(planLineStatusText({ ...returned, ...back.patch }, 1_000_000)).toBe('Awaiting finance');
    expect(back.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([[
      ANALYST, `Head of Brand, Meridian edited and resubmitted plan line ${NAME} (€42,017) after finance returned it. It is waiting on your finance approval.`,
    ]]);
  });
});

describe('FIN-007 and FIN-008: CMO approves, finance returns, the requester resubmits, finance approves', () => {
  it('walks the return loop through the pages', () => {
    storeRows('intakeRequests', [submitted, ...edb.intakeRequests]);

    /* The CMO approves: a Draft line "Awaiting finance" on Budget structure. */
    mountPage(ApprovalsInbox, '/approvals', signInAs(null, 'CMO'));
    const queued = screen.getAllByTestId('plan-request-queue-row').find((r) => r.getAttribute('data-row-id') === 'REQ-011') as HTMLElement;
    fireEvent.click(within(queued).getByRole('button', { name: 'Approve REQ-011' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    const financeLine = storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.planLineId === LINE_ID) as BudgetLine;
    expect(financeLine).toMatchObject({ status: 'Draft' });

    /* The Finance Analyst sees the Draft line with Approve line and Return; Return needs a reason. */
    cleanup();
    mountPage(FinancePage, '/finance', signInAs(ANALYST, 'Finance Analyst'));
    const row = financeRow(financeLine.id);
    expect(within(row).getByTestId('line-finance-state')).toHaveTextContent('Awaiting finance');
    expect(within(row).getByRole('button', { name: `Approve ${NAME}` })).toHaveTextContent('Approve line');
    fireEvent.click(within(row).getByRole('button', { name: `Return ${NAME}` }));
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Return plan line ${NAME}, €42,017?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    expect(storedLine().financeReturn).toBeUndefined();
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: REASON } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    expect(storedLine().financeReturn).toMatchObject({ by: ANALYST, reason: REASON });
    expect(within(financeRow(financeLine.id)).getByTestId('line-finance-state')).toHaveTextContent('Returned to requester');
    expect(within(financeRow(financeLine.id)).queryByRole('button', { name: `Approve ${NAME}` })).toBeNull();
    expect(within(financeRow(financeLine.id)).getByTestId('line-returned')).toHaveTextContent(REASON);

    /* The requester is told. */
    const told = noticesTo(`${PLAN_LINE_RETURNED_PREFIX}${LINE_ID}-${HEAD_OF_BRAND}`);
    expect(told.map((n) => n.message)).toEqual([
      `Finance returned plan line ${NAME} (€42,017): ${REASON} Edit the request and resubmit it to finance. Returned by Marketing Finance Analyst, Meridian on ${ON}.`,
    ]);

    /* The requester edits the request and resubmits it to finance. */
    cleanup();
    mountPage(PlanningPage, '/planning', signInAs(HEAD_OF_BRAND, 'Brand Manager'));
    const requestRow = screen.getAllByRole('button', { name: NAME })[0].closest('tr') as HTMLElement;
    expect(requestRow).toHaveTextContent('Returned by finance');
    fireEvent.click(within(requestRow).getByRole('button', { name: NAME }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('finance-returned')).toHaveTextContent(`Returned by finance (Marketing Finance Analyst, Meridian) on ${ON}: ${REASON} Edit the request and resubmit it to finance.`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resubmit to finance' }));
    expect(storedLine().financeReturn).toBeUndefined();
    expect(noticesTo(`NTF-PLN-ASK-${LINE_ID}-${ANALYST}`).map((n) => n.message)).toContain(
      `Head of Brand, Meridian edited and resubmitted plan line ${NAME} (€42,017) after finance returned it. It is waiting on your finance approval.`,
    );

    /* Back with finance: Approve line again. */
    cleanup();
    mountPage(FinancePage, '/finance', signInAs(ANALYST, 'Finance Analyst'));
    expect(within(financeRow(financeLine.id)).getByTestId('line-finance-state')).toHaveTextContent('Awaiting finance');
    expect(within(financeRow(financeLine.id)).getByRole('button', { name: `Approve ${NAME}` })).toBeEnabled();
  });

  it('the Approvals queue offers Return beside Approve line', () => {
    storeRows('intakeRequests', [{ ...submitted, status: 'Approved' }, ...edb.intakeRequests]);
    storeRows('planning.planLines', [
      { id: LINE_ID, name: NAME, source: 'request', requestId: 'REQ-011', brandId: 'BRD-003', regionIds: [], fiscalYear: 'FY27', planned: HELD, forecast: HELD, actuals: {}, locked: false, budgetApproved: false },
      ...planning.planLines,
    ]);
    mountPage(ApprovalsInbox, '/approvals', signInAs(ANALYST, 'Finance Analyst'));
    const queued = screen.getAllByTestId('plan-line-queue-row').find((r) => r.getAttribute('data-row-id') === LINE_ID) as HTMLElement;
    fireEvent.click(within(queued).getByRole('button', { name: `Return line ${LINE_ID}` }));
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: REASON } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    expect(storedLine().financeReturn).toMatchObject({ reason: REASON });
    expect(screen.queryAllByTestId('plan-line-queue-row').some((r) => r.getAttribute('data-row-id') === LINE_ID)).toBe(false);
  });
});

describe('BUDG-003 (kept): a one-brand Brand Manager does not see the business-unit total', () => {
  const unitFigure = async () => (await screen.findByTestId('planned-BU-BPC', {}, { timeout: 5000 })).textContent;
  const amount = (text: string | null) => Number((text ?? '').replace(/[^\d.]/g, ''));

  it('the Beauty & Personal Care card reads the brand manager’s own brand, below the Head of Brand’s unit figure', async () => {
    const bm = people.find((p) => p.name === 'Brand Manager, Beauty & Personal Care') as (typeof people)[number];
    expect(bm.brandIds).toHaveLength(1);
    mountPage(BudgetPage, '/budget', signInAs(HEAD_OF_BRAND, 'Brand Manager'));
    const whole = await unitFigure();
    cleanup();
    mountPage(BudgetPage, '/budget', signInAs(bm.id, 'Brand Manager'));
    const own = await unitFigure();
    expect(own).toMatch(/^€/);
    expect(amount(own)).toBeLessThan(amount(whole));
  });
});
