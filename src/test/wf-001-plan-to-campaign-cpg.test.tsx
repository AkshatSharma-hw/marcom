/**
 * WF-001 on Meridian: planning request → annual plan → finance → campaign, walked as the fix
 * list's chain table. The Head of Brand raises a Hearth Tea request, the CMO is told and
 * decides it on Approvals, the requester and the Finance Analyst are told, the line is on
 * /finance "Awaiting finance", the Finance Analyst funds it through the confirm, the plan
 * item sheet names the approver, and "Create campaign" opens New campaign with the line's
 * goal and the funded amount; the campaign links back and its owner is told.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { EXECUTION_COLLECTIONS, type ExecutionRecord } from '@/data/enterprise/execution';
import { FINANCE_COLLECTIONS, type BudgetLine } from '@/data/enterprise/finance';
import {
  decideRequest, getPlanningSeed, requestDecidedNotices, requestSubmittedNotices,
  type PlanLine, type PlanRequest,
} from '@/data/enterprise/planning';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { BRIEF_COLLECTIONS, type CreativeBrief } from '@/data/enterprise/creative';
import type { AppRole, Campaign, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency, fmtDate } from '@/lib/format';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CampaignList from '@/pages/CampaignList';
import FinancePage from '@/pages/FinancePage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const edb = getEnterpriseDB(PACK);
const planning = getPlanningSeed(PACK);
const people = routablePeople(PACK);
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;

const NAME = 'G4 Hearth Tea iced launch request';
const HEAD_OF_BRAND = idOf('Head of Brand, Meridian');
const CMO = idOf('Chief Marketing Officer, Meridian');
const ANALYST = idOf('Marketing Finance Analyst, Meridian');
const LINE_ID = 'PLN-REQ-011';
const HELD = 45_000;
const ON = fmtDate(DEMO_NOW_ISO);

/* A Hearth Tea draft on Hearth Tea's own focus area, goal and personas (PLAN-003), raised by the Head of Brand. */
const hearth = edb.intakeRequests.find((r) => r.id === 'REQ-001') as PlanRequest;
const draft: PlanRequest = {
  ...hearth,
  id: 'REQ-011',
  name: NAME,
  status: 'Draft',
  locked: false,
  requestedBudget: HELD,
  requiredBy: '2027-01-15',
  ownerStakeholderId: HEAD_OF_BRAND,
  requesterStakeholderId: HEAD_OF_BRAND,
  personaIds: planning.requestPersonas['REQ-001'],
  ideaId: undefined,
  savedAt: DEMO_NOW_ISO,
};
const goal = edb.goals.find((g) => g.id === hearth.goalId);

const signInAs = (personId: string | null, role: AppRole) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const noticesTo = (prefix: string) => storedRows<Notification>('notifications').filter((n) => n.id.startsWith(prefix));
const financeRow = (id: string) =>
  screen.getAllByTestId('finance-lines-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WF-001: the hand-off wording', () => {
  const context = { people, brandName: () => 'Hearth Tea', money: fmtCurrency, existingIds: new Set<string>() };

  it('runs on Meridian, in euros', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(fmtCurrency(HELD)).toBe('€42,017');
    expect(goal).toBeDefined();
  });

  it('tells the CMO a request is waiting, with amount, brand and the required-by date', () => {
    const [notice] = requestSubmittedNotices({ ...draft, status: 'Submitted' }, context);
    expect(notice.recipientStakeholderId).toBe(CMO);
    expect(notice.message).toBe(`REQ-011 ${NAME} from Head of Brand, Meridian is waiting on your decision (€42,017, Hearth Tea), required by Jan 15.`);
  });

  it('needs a reason to reject or send back, and a send-back reopens the request as a draft', () => {
    const submitted = { ...draft, status: 'Submitted' } as PlanRequest;
    const weights = planning.weights[0].weights;
    expect(decideRequest(submitted, 'Declined', weights, CMO)).toMatchObject({ ok: false });
    expect(decideRequest(submitted, 'Changes requested', weights, CMO, undefined, 'short')).toMatchObject({ ok: false });
    const back = decideRequest(submitted, 'Changes requested', weights, CMO, undefined, 'Split the iced launch by retailer.');
    expect(back).toMatchObject({ ok: true, patch: { status: 'Draft', changesRequested: { note: 'Split the iced launch by retailer.', by: CMO } } });
    expect(requestDecidedNotices(submitted, 'Changes requested', 'Split the iced launch by retailer.', CMO, context).map((n) => [n.recipientStakeholderId, n.message]))
      .toEqual([[HEAD_OF_BRAND, 'REQ-011 needs changes: Split the iced launch by retailer.']]);
    expect(requestDecidedNotices(submitted, 'Declined', 'Not in this year’s plan.', CMO, context)[0].message)
      .toBe(`REQ-011 was rejected by the CMO on ${ON}: Not in this year’s plan.`);
  });
});

describe('WF-001: request to campaign, through the pages', () => {
  it('gives the Finance Analyst Planning > Budget with the tolerance and the reload (PLAN-002)', () => {
    mountPage(PlanningPage, '/planning', signInAs(null, 'Finance Analyst'));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Budget' }), { button: 0 });
    expect((document.getElementById('budget-tolerance') as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Reload extract' })).toBeTruthy();
  });

  it('walks the chain: submit, CMO decision, finance funding, campaign from the funded line', () => {
    storeRows('intakeRequests', [draft, ...edb.intakeRequests]);

    /* Step 1. The Head of Brand submits; the CMO's bell has the line. */
    mountPage(PlanningPage, '/planning', signInAs(HEAD_OF_BRAND, 'Brand Manager'));
    const draftRow = screen.getAllByText(NAME).map((e) => e.closest('li')).find(Boolean) as HTMLElement;
    fireEvent.click(within(draftRow).getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')?.status).toBe('Submitted');
    expect(noticesTo(`NTF-PRQ-ASK-REQ-011-${CMO}`).map((n) => n.message)).toEqual([
      `REQ-011 ${NAME} from Head of Brand, Meridian is waiting on your decision (€42,017, Hearth Tea), required by Jan 15.`,
    ]);

    /* Only the CMO decides: the VP of Brand reads who it waits on, with no buttons. */
    cleanup();
    mountPage(PlanningPage, '/planning', signInAs(null, 'VP of Brand'));
    const vpRow = screen.getAllByText(NAME).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;
    expect(vpRow).toHaveTextContent('Waiting on CMO (Chief Marketing Officer, Meridian)');
    expect(within(vpRow).queryByRole('button', { name: 'Approve' })).toBeNull();

    /* Step 2. The CMO approves on Approvals; the requester and the Finance Analyst are told. */
    cleanup();
    mountPage(ApprovalsInbox, '/approvals', signInAs(null, 'CMO'));
    const queued = screen.getAllByTestId('plan-request-queue-row').find((r) => r.getAttribute('data-row-id') === 'REQ-011') as HTMLElement;
    expect(queued).toHaveTextContent(`Plan request · REQ-011 · ${NAME}`);
    fireEvent.click(within(queued).getByRole('button', { name: 'Approve REQ-011' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')).toMatchObject({ status: 'Approved', decidedBy: CMO });
    expect(noticesTo(`NTF-PRQ-DEC-REQ-011-${HEAD_OF_BRAND}`).map((n) => n.message)).toEqual([
      `REQ-011 was approved by the CMO on ${ON} and entered the annual plan. It is waiting on finance.`,
    ]);
    expect(noticesTo(`NTF-PLN-ASK-${LINE_ID}-${ANALYST}`).map((n) => n.message)).toEqual([
      `REQ-011 ${NAME} (€42,017, Hearth Tea) entered the annual plan and is waiting on your finance approval.`,
    ]);

    /* FIN-007: the line is on Budget structure at once, a draft "Awaiting finance". */
    const financeLine = storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.planLineId === LINE_ID) as BudgetLine;
    expect(financeLine).toMatchObject({ name: NAME, brandId: 'BRD-003', status: 'Draft', amount: HELD });
    expect(financeLine.category).not.toBe('');

    /* Step 3. The Finance Analyst funds it on /finance through the confirm, the planning rule there too. */
    cleanup();
    mountPage(FinancePage, '/finance', signInAs(null, 'Finance Analyst'));
    expect(within(financeRow(financeLine.id)).getByTestId('line-finance-state')).toHaveTextContent('Awaiting finance');
    fireEvent.click(within(financeRow(financeLine.id)).getByRole('button', { name: `Approve ${NAME}` }));
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Approve plan line ${NAME}, €42,017?`);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    expect(storedRows<PlanLine>('planning.planLines').find((l) => l.id === LINE_ID)).toMatchObject({ budgetApproved: true, budgetApprovedBy: ANALYST });
    expect(storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.id === financeLine.id)).toMatchObject({ status: 'Approved', approverStakeholderId: ANALYST });
    expect(noticesTo(`NTF-PLN-${LINE_ID}-${HEAD_OF_BRAND}`).map((n) => n.message)).toEqual([
      `Your plan line ${NAME} is funded (€42,017), approved by Marketing Finance Analyst, Meridian on ${ON}.`,
    ]);
    expect(noticesTo(`NTF-PLN-${LINE_ID}-${CMO}`).map((n) => n.message)).toEqual([
      `Plan line ${NAME} (€42,017) approved by Marketing Finance Analyst, Meridian on ${ON}.`,
    ]);

    /* The plan item sheet names the approver and the day, and offers "Create campaign". */
    cleanup();
    mountPage(PlanningPage, '/planning', signInAs(null, 'CMO'));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Annual plan' }), { button: 0 });
    fireEvent.click(screen.getByRole('button', { name: `Open details for ${NAME}` }));
    const sheet = screen.getByRole('dialog');
    expect(sheet).toHaveTextContent('Finance approval');
    expect(sheet).toHaveTextContent('Marketing Finance Analyst, Meridian');
    expect(sheet).toHaveTextContent(ON);
    expect(within(sheet).getByRole('button', { name: 'Create campaign' })).toBeTruthy();

    /* Step 4. "Create campaign" opens New campaign filled from the line, the budget fixed. */
    cleanup();
    mountPage(CampaignList, `/campaigns?planLine=${LINE_ID}`, signInAs(null, 'CMO'));
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText(/^Budget allocation/) as HTMLInputElement).value).toBe('€42,017');
    expect((within(dialog).getByLabelText(/^Budget allocation/) as HTMLInputElement).readOnly).toBe(true);
    expect(within(dialog).getByTestId('campaign-plan-link')).toHaveTextContent(goal?.title ?? '');
    /* CAMP-001: the classification is chosen, never defaulted. */
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Classification' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Public' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Create draft/ }));

    const campaign = storedRows<Campaign>('campaigns').find((c) => c.name === NAME) as Campaign;
    expect(campaign).toMatchObject({ brandId: 'BRD-003', budgetAllocation: HELD, status: 'Draft', ownerStakeholderId: HEAD_OF_BRAND });
    expect(campaign.regionIds.length).toBeGreaterThan(0);
    expect(storedRows<ExecutionRecord>(EXECUTION_COLLECTIONS.records).find((r) => r.id === campaign.id))
      .toMatchObject({ goalId: hearth.goalId, focusAreaId: hearth.focusAreaId });
    expect(storedRows<PlanLine>('planning.planLines').find((l) => l.id === LINE_ID)?.campaignId).toBe(campaign.id);
    /* CRE-014: the campaign's brief is in the one brief store, Briefs & testing. */
    expect(storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).some((b) => b.campaignId === campaign.id && b.stage === 'Draft')).toBe(true);
    expect(noticesTo(`NTF-CMP-PLN-${campaign.id}-${HEAD_OF_BRAND}`).map((n) => n.message)).toEqual([
      `${NAME} was created from plan line ${NAME} by Chief Marketing Officer, Meridian. It is a draft owned by you, budget €42,017.`,
    ]);

    /* The plan line now links to its campaign. */
    cleanup();
    mountPage(PlanningPage, '/planning', signInAs(null, 'CMO'));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Annual plan' }), { button: 0 });
    expect(screen.getAllByRole('link', { name: NAME }).some((a) => a.getAttribute('href') === `/campaigns/${campaign.id}`)).toBe(true);
  });
});
