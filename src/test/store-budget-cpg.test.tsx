/**
 * APPR-004 on Meridian. The Store Marketing Manager "approves local promotion plans within
 * the approved store budget only": a Local Promotions Coordinator's €5,000,000 request is
 * not approved like the €5,000 one. Above what is left of the store budget, Approve is
 * replaced by "Over store budget (€… left) — send back or escalate to Regional Retail
 * Manager", and Escalate passes it to the Regional Retail Manager. A cleared request
 * reads "Cleared by …, waiting on CMO". The rule is proved on its own, then on the pages.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { leadReviewFor } from '@/data/enterprise/orgApproval';
import type { PlanRequest } from '@/data/enterprise/planning';
import {
  STORE_BUDGET_ESCALATION_ROLE, decideIntakeLeadReview, escalateIntakeLeadReview, storeBudgetBlock, storeBudgetRemaining, storeBudgetSeed,
} from '@/data/enterprise/storeBudget';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { usdPerUnit } from '@/lib/money';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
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
const storeManager = personOf('Store Marketing Manager');
const regional = personOf('Regional Retail Manager');
const brandId = coordinator.brandIds[0];
/* Amounts are typed in euros and held in USD, at the company's rate. */
const eur = (amount: number) => amount * usdPerUnit('EUR', PACK);
const seedRequests = getEnterpriseDB(PACK).intakeRequests as PlanRequest[];
const budgets = storeBudgetSeed(PACK);

const submitted = (id: string, name: string, euros: number): PlanRequest => ({
  ...seedRequests[0],
  /* Report R59: requests carry a market; a store request is the India store's. */
  id, name, status: 'Submitted', locked: false, brandId, regionIds: ['REG-IN'],
  requestedBudget: eur(euros),
  ownerStakeholderId: coordinator.id,
  requesterStakeholderId: coordinator.id,
  leadReview: leadReviewFor(coordinator, brandId, people, DEMO_NOW_ISO) ?? undefined,
});
const small = submitted('REQ-011', 'Diwali endcap, one store', 5_000);
const blitz = submitted('REQ-012', 'Mega festive blitz, all stores', 5_000_000);

describe('APPR-004: the store budget rule on Meridian', () => {
  it('routes the coordinator to the Store Marketing Manager, whose account has one store budget', () => {
    expect(small.leadReview).toMatchObject({ leadRole: 'Store Marketing Manager', leadStakeholderId: storeManager.id, state: 'Waiting' });
    expect(budgets).toEqual([
      expect.objectContaining({ leadStakeholderId: storeManager.id, account: 'Bazaar Square account', amount: eur(50_000) }),
    ]);
    expect(budgets[0].basis).toMatch(/^Proposed: the data set holds no store budget/);
  });

  it('refuses the €5,000,000 request above the store budget and clears the €5,000 one', () => {
    const requests = [small, blitz];
    expect(storeBudgetBlock(small, budgets, requests)).toBeNull();
    expect(storeBudgetBlock(blitz, budgets, requests)).toBe('Over store budget (€50,000 left) — send back or escalate to Regional Retail Manager');
    expect(decideIntakeLeadReview(blitz, 'Approved', storeManager.id, '', DEMO_NOW_ISO, { budgets, requests })).toEqual({
      ok: false, error: 'Over store budget (€50,000 left) — send back or escalate to Regional Retail Manager',
    });
    /* Sending back is never held by the budget. */
    expect(decideIntakeLeadReview(blitz, 'Changes requested', storeManager.id, 'Scope it to one store.', DEMO_NOW_ISO, { budgets, requests }).ok).toBe(true);

    const cleared = decideIntakeLeadReview(small, 'Approved', storeManager.id, '', DEMO_NOW_ISO, { budgets, requests });
    expect(cleared).toMatchObject({ ok: true, leadReview: { state: 'Approved', decidedBy: storeManager.id } });
    if (cleared.ok === false) return;
    const after = [{ ...small, leadReview: cleared.leadReview }, blitz];
    expect(storeBudgetRemaining(storeManager.id, budgets, after)).toBeCloseTo(eur(45_000));
    expect(storeBudgetBlock(blitz, budgets, after)).toBe('Over store budget (€45,000 left) — send back or escalate to Regional Retail Manager');
  });

  it('holds only a store-level review to the store budget, and never lets anyone else decide it', () => {
    const atRegion = { ...blitz, leadReview: { ...(blitz.leadReview as NonNullable<PlanRequest['leadReview']>), leadRole: STORE_BUDGET_ESCALATION_ROLE, leadStakeholderId: regional.id } };
    expect(storeBudgetBlock(atRegion, budgets, [atRegion])).toBeNull();
    expect(decideIntakeLeadReview(small, 'Approved', coordinator.id, '', DEMO_NOW_ISO, { budgets, requests: [small] }).ok).toBe(false);
  });

  it('escalates the over-budget request to the Regional Retail Manager, India', () => {
    const outcome = escalateIntakeLeadReview(blitz, storeManager.id, people, '', DEMO_NOW_ISO);
    expect(outcome).toMatchObject({
      ok: true,
      leadReview: {
        leadRole: 'Regional Retail Manager', leadStakeholderId: regional.id, state: 'Waiting', submittedBy: coordinator.id,
        escalatedFrom: { stakeholderId: storeManager.id, role: 'Store Marketing Manager', reason: 'Over the store budget.' },
      },
    });
    expect(regional.name).toBe('Regional Retail Manager, India');
    expect(escalateIntakeLeadReview(blitz, coordinator.id, people, '', DEMO_NOW_ISO).ok).toBe(false);
  });
});

describe('APPR-004 on the Meridian approvals inbox and planning page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
    storeRows('intakeRequests', [small, blitz, ...seedRequests]);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const rowOf = (id: string) => document.querySelector(`[data-testid="lead-queue-row"][data-row-id="${id}"]`) as HTMLElement;
  const stored = (id: string) => storedRows<PlanRequest>('intakeRequests').find((r) => r.id === id);

  it('as Store Marketing Manager, the €5,000,000 request shows the over-budget text, no Approve', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    const row = within(rowOf('REQ-012'));
    expect(row.getByTestId('lead-queue-approve-block')).toHaveTextContent('Over store budget (€50,000 left) — send back or escalate to Regional Retail Manager');
    expect(row.queryByRole('button', { name: 'Approve REQ-012' })).toBeNull();
    expect(row.getByRole('button', { name: 'Send back REQ-012' })).toBeInTheDocument();
    /* The €5,000 one is within the budget and keeps its Approve. */
    expect(within(rowOf('REQ-011')).getByRole('button', { name: 'Approve REQ-011' })).toBeInTheDocument();
    expect(within(rowOf('REQ-011')).queryByTestId('lead-queue-approve-block')).toBeNull();
  });

  it('clearing the €5,000 request leaves €45,000, and it reads "waiting on CMO" in planning', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Approve REQ-011' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(stored('REQ-011')?.leadReview).toMatchObject({ state: 'Approved', decidedBy: storeManager.id });
    expect(within(rowOf('REQ-012')).getByTestId('lead-queue-approve-block')).toHaveTextContent('Over store budget (€45,000 left)');

    cleanup();
    mountPage(PlanningPage, '/planning?tab=intake', 'CMO');
    const requestRow = screen.getByRole('button', { name: 'Diwali endcap, one store' }).closest('tr') as HTMLElement;
    expect(within(requestRow).getByText(`Cleared by ${storeManager.name}, waiting on CMO`)).toBeInTheDocument();
  });

  it('Escalate passes the €5,000,000 request to the Regional Retail Manager, who can decide it', () => {
    mountPage(ApprovalsInbox, '/approvals', 'Store Marketing Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Escalate to Regional Retail Manager REQ-012' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Escalate to Regional Retail Manager' }));
    expect(stored('REQ-012')?.leadReview).toMatchObject({ leadRole: 'Regional Retail Manager', leadStakeholderId: regional.id, state: 'Waiting' });
    expect(rowOf('REQ-012')).toBeNull();

    cleanup();
    mountPage(ApprovalsInbox, '/approvals', 'Regional Retail Manager');
    expect(within(rowOf('REQ-012')).getByText(/escalated by the Store Marketing Manager/)).toBeInTheDocument();
    expect(within(rowOf('REQ-012')).getByRole('button', { name: 'Approve REQ-012' })).toBeInTheDocument();
  });
});
