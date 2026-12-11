/**
 * WF-001 variant on Meridian: a promoted idea enters the same chain as a planning request.
 * Promoted by the CMO, IDE-009 (Sparkle Dish, UK) opens a draft campaign owned by Brand
 * Manager, Home Care, with the idea's focus area, goal and KPI, and its budget estimate is a
 * plan line "Awaiting finance" on /finance (FIN-007); the Finance Analyst and the owner are
 * told. Promoted by the Campaign Manager, the request waits on the CMO. And a store request
 * the CMO approves from "Requests cleared by your team" makes the same finance line.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { EXECUTION_COLLECTIONS, type ExecutionRecord } from '@/data/enterprise/execution';
import { FINANCE_COLLECTIONS, type BudgetLine } from '@/data/enterprise/finance';
import { defaultIdeaOwner, ideaPlanLinks, requestFromIdea } from '@/data/enterprise/ideaPlan';
import { leadReviewFor } from '@/data/enterprise/orgApproval';
import { NEUTRAL_SCORES, type PlanLine, type PlanRequest } from '@/data/enterprise/planning';
import { GATE_COLLECTION } from '@/data/enterprise/stageGates';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Campaign, Idea, Notification } from '@/data/types';
import { usdPerUnit } from '@/lib/money';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import FinancePage from '@/pages/FinancePage';
import IdeationHub from '@/pages/IdeationHub';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;
const CMO = idOf('Chief Marketing Officer, Meridian');
const CAMPAIGN_MANAGER = idOf('Campaign Manager, Meridian Marketing');
const ANALYST = idOf('Marketing Finance Analyst, Meridian');
const HOME_CARE_BM = idOf('Brand Manager, Home Care');
const IDEA = db.ideas.find((i) => i.id === 'IDE-009') as Idea;
const seedRequests = edb.intakeRequests as PlanRequest[];

const signInAs = (role: AppRole, personId?: string) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const notices = () => storedRows<Notification>('notifications');
const promote = () => {
  const row = document.getElementById(`idea-${IDEA.id}`) as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: 'Promote to campaign' }));
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  /* Report R41: an idea is promoted on a standing Go at its stage gate. */
  storeRows(GATE_COLLECTION, [{ id: 'GTD-1', ideaId: IDEA.id, gate: 'G0', verdict: 'Go', decidedByStakeholderId: CMO, decidedOn: '2026-12-01', reason: '' }]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WF-001 variant: the rules', () => {
  it('links IDE-009 to its own focus area and goal, and the brand’s Brand Manager owns it', () => {
    const links = ideaPlanLinks(IDEA, edb.focusAreas, edb.goals);
    expect(edb.focusAreas.find((f) => f.id === links.focusAreaId)?.name).toBe('Multi-buy reduction in UK grocery');
    /* STRAT-006: the initiative reference sits in the goal's source, not its title. */
    expect(edb.goals.find((g) => g.id === links.goalId)?.source).toMatch(/SI-2026-002/);
    expect(defaultIdeaOwner(people, IDEA.brandId, CMO)).toBe(HOME_CARE_BM);
  });

  it('the CMO’s promotion is the CMO’s decision; anyone else’s waits on the CMO', () => {
    const input = {
      name: 'x', budget: 1000, ownerId: HOME_CARE_BM, campaignId: 'CMP-099', focusAreaId: 'FOC-002', goalId: 'GOL-003',
      requiredBy: '2027-01-01', weights: NEUTRAL_SCORES,
    };
    const byCmo = requestFromIdea(IDEA, { ...input, promoterId: CMO, promoterRole: 'CMO' });
    expect(byCmo.request).toMatchObject({ status: 'Approved', decidedBy: CMO, ideaId: 'IDE-009', campaignId: 'CMP-099', requesterStakeholderId: CMO });
    const byManager = requestFromIdea(IDEA, { ...input, promoterId: CAMPAIGN_MANAGER, promoterRole: 'Campaign Manager' });
    expect(byManager.request.status).toBe('Submitted');
    expect(byManager.request.decidedBy).toBeUndefined();
  });
});

describe('WF-001 variant: promote on /ideas', () => {
  it('as CMO: the campaign carries focus area, goal and 1 KPI, is owned by Brand Manager, Home Care, and its line awaits finance', () => {
    mountPage(IdeationHub, '/ideas', signInAs('CMO', CMO));
    promote();
    const plan = screen.getByTestId('promote-plan');
    expect(plan).toHaveTextContent('Multi-buy reduction in UK grocery');
    expect(plan).toHaveTextContent('New, awaiting finance');
    expect(screen.getByRole('combobox', { name: 'Owner' })).toHaveTextContent('Brand Manager, Home Care');
    fireEvent.click(screen.getByRole('button', { name: 'Create draft campaign' }));

    const campaign = storedRows<Campaign>('campaigns').find((c) => c.ideaId === IDEA.id && !db.campaigns.some((s) => s.id === c.id)) as Campaign;
    expect(campaign.ownerStakeholderId).toBe(HOME_CARE_BM);
    expect(campaign.kpiIds).toHaveLength(1);
    expect(campaign.strategyId).toBe('STR-002');
    expect(storedRows<ExecutionRecord>(EXECUTION_COLLECTIONS.records).find((r) => r.id === campaign.id)).toMatchObject({ focusAreaId: 'FOC-002', goalId: 'GOL-003' });

    const request = storedRows<PlanRequest>('intakeRequests').find((r) => r.campaignId === campaign.id) as PlanRequest;
    expect(request).toMatchObject({ status: 'Approved', ideaId: IDEA.id, decidedBy: CMO, requestedBudget: campaign.budgetAllocation });
    const line = storedRows<PlanLine>('planning.planLines').find((l) => l.requestId === request.id) as PlanLine;
    expect(line).toMatchObject({ campaignId: campaign.id, budgetApproved: false, planned: campaign.budgetAllocation, regionIds: [IDEA.regionId] });
    const financeLine = storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.planLineId === line.id) as BudgetLine;
    expect(financeLine).toMatchObject({ status: 'Draft', campaignId: campaign.id, ownerStakeholderId: HOME_CARE_BM });

    expect(notices().find((n) => n.recipientStakeholderId === ANALYST && n.subjectId === line.id)?.message)
      .toMatch(/entered the annual plan and is waiting on your finance approval\.$/);
    expect(notices().find((n) => n.recipientStakeholderId === HOME_CARE_BM && n.subjectId === campaign.id)?.message)
      .toBe(`${campaign.name} was created from idea ${IDEA.title} by Chief Marketing Officer, Meridian. It is a draft owned by you.`);

    cleanup();
    mountPage(FinancePage, '/finance?tab=structure', signInAs('Finance Analyst', ANALYST));
    const row = screen.getAllByTestId('finance-lines-row').find((r) => r.getAttribute('data-row-id') === financeLine.id) as HTMLElement;
    expect(row).toHaveTextContent('Awaiting finance');
  });

  it('as Campaign Manager: the request waits on the CMO, who is told', () => {
    mountPage(IdeationHub, '/ideas', signInAs('Campaign Manager', CAMPAIGN_MANAGER));
    promote();
    expect(screen.getByTestId('promote-plan')).toHaveTextContent('New request, waiting on the CMO, then finance');
    fireEvent.click(screen.getByRole('button', { name: 'Create draft campaign' }));
    const request = storedRows<PlanRequest>('intakeRequests').find((r) => r.ideaId === IDEA.id && r.campaignId) as PlanRequest;
    expect(request.status).toBe('Submitted');
    expect(storedRows<PlanLine>('planning.planLines').some((l) => l.requestId === request.id)).toBe(false);
    expect(notices().find((n) => n.recipientStakeholderId === CMO && n.subjectId === request.id)?.message).toMatch(/is waiting on your decision/);
  });
});

describe('WF-001 and WF-007: a cleared store request approved from Approvals', () => {
  it('makes the finance line "Awaiting finance" and tells the Finance Analyst, as Planning > Intake does', () => {
    const coordinator = people.find((p) => p.role === 'Local Promotions Coordinator') as (typeof people)[number];
    const smm = people.find((p) => p.role === 'Store Marketing Manager') as (typeof people)[number];
    const review = leadReviewFor(coordinator, 'BRD-005', people, DEMO_NOW_ISO);
    const cleared: PlanRequest = {
      ...seedRequests[0], id: 'REQ-011', name: 'Silk Hair sampling days', status: 'Submitted', locked: false, brandId: 'BRD-005',
      requestedBudget: 12_000 * usdPerUnit('EUR', PACK), ownerStakeholderId: coordinator.id, requesterStakeholderId: coordinator.id,
      leadReview: review ? { ...review, state: 'Approved', decidedBy: smm.id, decidedAt: DEMO_NOW_ISO } : undefined,
    };
    storeRows('intakeRequests', [cleared, ...seedRequests]);
    mountPage(ApprovalsInbox, '/approvals', signInAs('CMO', CMO));
    const row = within(document.querySelector('[data-testid="plan-decision-row"][data-row-id="REQ-011"]') as HTMLElement);
    fireEvent.click(row.getByRole('button', { name: 'Approve REQ-011' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.planLineId === 'PLN-REQ-011')).toMatchObject({ status: 'Draft', brandId: 'BRD-005' });
    expect(notices().find((n) => n.recipientStakeholderId === ANALYST && n.subjectId === 'PLN-REQ-011')?.message)
      .toBe(`REQ-011 Silk Hair sampling days (€12,000, Silk Hair) entered the annual plan and is waiting on your finance approval.`);
  });
});
