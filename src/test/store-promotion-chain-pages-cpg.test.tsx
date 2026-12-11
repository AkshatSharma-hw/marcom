/**
 * WF-007 on the Meridian pages: the store check tells the CMO and the requester, the CMO
 * decides from Approvals, the Store Manager submits a store checklist from Execution that
 * the Store Marketing Manager decides from Approvals, the store budget line on /budget,
 * and a failed commerce feed reported to its owner and recovered. The rules themselves are
 * in store-promotion-chain-cpg.test.ts.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getPackDB } from '@/data/seed';
import { leadReviewFor } from '@/data/enterprise/orgApproval';
import type { PlanLine, PlanRequest } from '@/data/enterprise/planning';
import type { StoreChecklist } from '@/data/enterprise/storeChecklist';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { usdPerUnit } from '@/lib/money';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import BudgetPage from '@/pages/BudgetPage';
import CommercePage from '@/pages/CommercePage';
import ExecutionPage from '@/pages/ExecutionPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const coordinator = personOf('Local Promotions Coordinator');
const smm = personOf('Store Marketing Manager');
const storeManager = personOf('Store Manager');
const cmo = personOf('CMO');
const eur = (amount: number) => amount * usdPerUnit('EUR', PACK);
const seedRequests = getEnterpriseDB(PACK).intakeRequests as PlanRequest[];
const brandId = 'BRD-005';

const sampling: PlanRequest = {
  ...seedRequests[0],
  /* Report R59: requests carry a market; a store request is the India store's. */
  id: 'REQ-011', name: 'Silk Hair sampling days', status: 'Submitted', locked: false, brandId, regionIds: ['REG-IN'],
  requestedBudget: eur(12_000), ownerStakeholderId: coordinator.id, requesterStakeholderId: coordinator.id,
  leadReview: leadReviewFor(coordinator, brandId, people, DEMO_NOW_ISO) ?? undefined,
};

const notices = () => storedRows<Notification>('notifications');
const noticeTo = (id: string, text: string) => notices().find((n) => n.recipientStakeholderId === id && n.message.includes(text));
const confirm = (button: string, reason?: string) => {
  const dialog = within(screen.getByTestId('decision-confirm'));
  if (reason) fireEvent.change(dialog.getByRole('textbox'), { target: { value: reason } });
  fireEvent.click(dialog.getByRole('button', { name: button }));
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WF-007 step 2 to 3 on Approvals', () => {
  beforeEach(() => storeRows('intakeRequests', [sampling, ...seedRequests]));

  it('the store clears €12,000: the CMO is told and decides it in Approvals; the requester hears the outcome', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Approve REQ-011' }));
    confirm('Approve');
    expect(noticeTo(cmo.id, 'Silk Hair sampling days (€12,000, Bazaar Square) was cleared by Store Marketing Manager and is waiting on your decision.')).toBeDefined();
    expect(noticeTo(coordinator.id, 'Your request Silk Hair sampling days was cleared by Store Marketing Manager and is waiting on CMO.')).toBeDefined();

    cleanup();
    mountPage(ApprovalsInbox, '/approvals', 'CMO');
    const row = within(document.querySelector('[data-testid="plan-decision-row"][data-row-id="REQ-011"]') as HTMLElement);
    expect(row.getByText(/Silk Hair sampling days · €12,000 · Bazaar Square/)).toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: 'Approve REQ-011' }));
    confirm('Approve');
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')).toMatchObject({ status: 'Approved', decidedBy: cmo.id });
    expect(storedRows<PlanLine>('planning.planLines').some((l) => l.requestId === 'REQ-011')).toBe(true);
    expect(noticeTo(coordinator.id, 'was approved by Chief Marketing Officer, Meridian and entered the annual plan.')).toBeDefined();
    expect(document.querySelector('[data-testid="plan-decision-row"]')).toBeNull();
  });

  it('a send-back tells the coordinator the reason; the CMO declines a cleared request only with one', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Send back REQ-011' }));
    confirm('Send back', 'Split the amount per store.');
    expect(noticeTo(coordinator.id, 'Your request Silk Hair sampling days needs changes from Store Marketing Manager: Split the amount per store.')).toBeDefined();

    cleanup();
    const cleared = { ...sampling, leadReview: { ...sampling.leadReview!, state: 'Approved' as const, decidedBy: smm.id, decidedAt: DEMO_NOW_ISO } };
    storeRows('intakeRequests', [cleared, ...seedRequests]);
    mountPage(ApprovalsInbox, '/approvals', 'CMO');
    fireEvent.click(screen.getByRole('button', { name: 'Decline REQ-011' }));
    confirm('Decline');
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')?.status).toBe('Submitted');
    confirm('Decline', 'No sampling budget left this quarter.');
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')).toMatchObject({ status: 'Declined', decisionNote: 'No sampling budget left this quarter.' });
    expect(noticeTo(coordinator.id, 'Declined by Chief Marketing Officer, Meridian: No sampling budget left this quarter.')).toBeDefined();
  });
});

describe('WF-007 on Planning > Intake (minimum touch: Resubmit and the Event field)', () => {
  /* A Silk Hair request whose goal, focus area and personas fit the brand, so it validates. */
  const base = seedRequests.find((r) => r.id === 'REQ-006') as PlanRequest;
  const personaIds = getPackDB(PACK).customerPersonas.filter((p) => p.servesBrandIds?.includes(brandId)).map((p) => p.id).slice(0, 1);
  const sentBack: PlanRequest = {
    ...base, id: 'REQ-011', name: 'Silk Hair sampling days', status: 'Submitted', locked: false, personaIds,
    requestedBudget: eur(12_000), ownerStakeholderId: coordinator.id, requesterStakeholderId: coordinator.id,
    leadReview: { ...sampling.leadReview!, state: 'Changes requested', decidedBy: smm.id, decidedAt: DEMO_NOW_ISO, note: 'Split it per store.' },
  };

  it('PLAN-005: the coordinator resubmits a sent-back request and it is back in the Store Marketing Manager\'s queue', async () => {
    const { default: PlanningPage } = await import('@/pages/PlanningPage');
    storeRows('intakeRequests', [sentBack, ...seedRequests]);
    mountPage(PlanningPage, '/planning?tab=intake', 'Local Promotions Coordinator');
    fireEvent.click(screen.getByRole('button', { name: 'Silk Hair sampling days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit' }));
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-011')?.leadReview).toMatchObject({
      state: 'Waiting', leadStakeholderId: smm.id, resubmittedAt: DEMO_NOW_ISO,
    });
    expect(noticeTo(smm.id, 'Local Promotions Coordinator, India requests €12,000 for Silk Hair sampling days')).toBeDefined();

    cleanup();
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    const row = within(document.querySelector('[data-testid="lead-queue-row"][data-row-id="REQ-011"]') as HTMLElement);
    expect(row.getByText(/Intake request, resubmitted, from Local Promotions Coordinator, India/)).toBeInTheDocument();
  });

  it('PLAN-006: as Event Executive a request cannot be submitted without its event', async () => {
    const { default: PlanningPage } = await import('@/pages/PlanningPage');
    mountPage(PlanningPage, '/planning?tab=intake', 'Event Executive');
    fireEvent.click(screen.getAllByRole('button', { name: /New request/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(screen.getAllByText('Choose the event this budget pays for.').length).toBeGreaterThan(0);
  });
});

describe('WF-007 budget consumption on /budget', () => {
  it('the Store Marketing Manager reads its store line: proposed, cleared and remaining', async () => {
    const cleared = { ...sampling, leadReview: { ...sampling.leadReview!, state: 'Approved' as const, decidedBy: smm.id, decidedAt: DEMO_NOW_ISO } };
    storeRows('intakeRequests', [cleared, ...seedRequests]);
    mountPage(BudgetPage, '/budget', 'Store Marketing Manager');
    const line = await screen.findByTestId('store-budget-line', {}, { timeout: 5000 });
    expect(line).toHaveTextContent('Bazaar Square store promotions FY2026: €50,000 proposed · €12,000 cleared · €38,000 remaining');
    expect(within(line).getByText('Cleared, waiting on CMO')).toBeInTheDocument();
  });
});

describe('WF-007 step 5 on Execution and Approvals', () => {
  it('as Store Manager the store checklist opens first, and Submit reaches the Store Marketing Manager', () => {
    mountPage(ExecutionPage, '/execution', 'Store Manager');
    const card = within(document.querySelector('[data-testid="store-checklist"][data-row-id="SCL-001"]') as HTMLElement);
    expect(card.getByText('Silk Hair sampling days Nov 14-15')).toBeInTheDocument();
    expect(card.getByText(/Bazaar Square · owner Store Manager/)).toBeInTheDocument();
    const submit = card.getByRole('button', { name: 'Submit Silk Hair sampling days Nov 14-15 checklist' });
    expect(submit).toBeDisabled();
    for (const step of ['Confirm stock', 'Set up the display', 'Upload photo proof']) {
      fireEvent.click(card.getByRole('checkbox', { name: `${step}, Silk Hair sampling days Nov 14-15` }));
    }
    fireEvent.change(card.getByRole('textbox', { name: /Photo proof file name/ }), { target: { value: 'display-front.jpg' } });
    fireEvent.click(card.getByRole('button', { name: 'Submit Silk Hair sampling days Nov 14-15 checklist' }));
    expect(storedRows<StoreChecklist>('execution.storeChecklists').find((c) => c.id === 'SCL-001')).toMatchObject({
      status: 'Submitted', photoProof: 'display-front.jpg', leadReview: { leadStakeholderId: smm.id, state: 'Waiting' },
    });
    expect(noticeTo(smm.id, 'Silk Hair sampling days Nov 14-15 checklist from Store Manager, Bazaar Square account is waiting on your review.')).toBeDefined();

    cleanup();
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    const row = within(document.querySelector('[data-testid="lead-queue-row"][data-row-id="SCL-001"]') as HTMLElement);
    expect(row.getByText('Silk Hair sampling days Nov 14-15 checklist')).toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: 'Approve SCL-001' }));
    confirm('Approve');
    expect(storedRows<StoreChecklist>('execution.storeChecklists').find((c) => c.id === 'SCL-001')?.status).toBe('Approved');
    expect(noticeTo(storeManager.id, 'Your Silk Hair sampling days Nov 14-15 checklist was approved by Store Marketing Manager.')).toBeDefined();
  });
});

describe('WF-007 step 7 on Commerce connectors (CMRC-001)', () => {
  const feed = getCustomerDataSeed(PACK).connectors.find((c) => c.name === 'Commerce orders')!;
  const field = personOf('Field and Store Team');

  it('Field and Store Team names the owner and notifies them; the owner\'s retry tells it the feed is back', () => {
    mountPage(CommercePage, '/commerce?tab=feeds', 'Field and Store Team');
    expect(screen.queryByRole('link', { name: 'Open in Integrations' })).toBeNull();
    const owner = people.find((p) => p.id === feed.ownerStakeholderId)!;
    expect(screen.getByTestId('feed-owner')).toHaveTextContent(`Owner: ${owner.name}`);
    fireEvent.click(screen.getByRole('button', { name: `Notify connector owner of Commerce orders ${feed.id}` }));
    expect(noticeTo(owner.id, 'Commerce orders feed failed (authentication expired on the storefront API); Field and Store Team is waiting on it.')).toBeDefined();
    expect(screen.getByRole('button', { name: `Notify connector owner of Commerce orders ${feed.id}` })).toBeDisabled();

    cleanup();
    mountPage(CommercePage, '/commerce?tab=feeds', owner.role);
    fireEvent.click(screen.getByRole('button', { name: `Retry Commerce orders ${feed.id}` }));
    expect(noticeTo(field.id, 'Storefront orders are syncing again.')).toBeDefined();
  });
});
