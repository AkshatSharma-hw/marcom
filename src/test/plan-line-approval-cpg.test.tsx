/**
 * PLAN-001 on Meridian. Plan budget lines are approved by finance alone: the Marketing
 * Finance Analyst, and above the approval limit the Chief Executive acting as CFO after the
 * analyst (WF-001). Every other role reads "Awaiting finance". A line whose launch is in
 * Rework cannot be approved, nor one whose finance line has no category, and an approval is
 * confirmed first, recorded with who and when, and told to the next person, then to the
 * requester and the CMO.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getEnterpriseDB } from '@/data/enterprise';
import {
  annualPlan, approvePlanLine, getPlanningSeed, launchBlockOf, planningRights, type PlanLine, type PlanRequest,
} from '@/data/enterprise/planning';
import { routablePeople } from '@/data/enterprise/access';
import { getProgramsSeed } from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency, fmtDate } from '@/lib/format';
import { APP_ROLES } from '@/lib/rbac';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const seed = getPlanningSeed(PACK);
const plan = annualPlan(seed.planLines, edb.intakeRequests);
const launch = { campaigns: db.campaigns, contents: db.contents, approvals: db.approvals, stakeholders: db.stakeholders, claims: getBrandMarketSeed(PACK).claims };
const requestOf = (line: PlanLine) => edb.intakeRequests.find((r) => r.id === line.requestId) as PlanRequest;
const lineNamed = (name: string) => plan.find((l) => l.name === name && l.source === 'request') as PlanLine;

const GLOW_PURE = 'Launch the Glow Pure lightweight serum in India';
const SILK_HAIR = 'Silk Hair scalp-care shampoo';
const RETAIL_MEDIA = 'Retailer media test with Bazaar Square';
const NO_CATEGORY = 'Choose a category first: a budget line without one cannot be approved.';
const limit = getProgramsSeed(PACK).approvalLimit;
const cfoId = db.stakeholders.find((s) => s.role === 'Executive')?.id as string;
const CFO = 'Chief Executive, Meridian Consumer Group';
const BLOCKED = 'Blocked: launch in Rework, claim not substantiated';
const ANALYST = 'Marketing Finance Analyst, Meridian';
const analystId = 'STK-G06';
const cmoId = db.stakeholders.find((s) => s.role === 'CMO')?.id as string;

const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const rowWith = (text: string) => screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PLAN-001: finance approves plan budget lines', () => {
  it('gives the line approval to the Finance Analyst and the Executive, and no one else', () => {
    expect(activeDemoPackId()).toBe(PACK);
    const approvers = APP_ROLES.filter((role) => planningRights(role).canApproveBudget);
    expect([...approvers].sort()).toEqual(['Executive', 'Finance Analyst']);
  });

  it('blocks the Glow Pure serum line while its launch page is in Rework and its claim is not substantiated', () => {
    const glow = lineNamed(GLOW_PURE);
    const silk = lineNamed(SILK_HAIR);
    expect(glow.budgetApproved).toBe(false);
    expect(launchBlockOf(requestOf(glow), launch)).toBe(BLOCKED);
    expect(launchBlockOf(requestOf(silk), launch)).toBeNull();
  });

  it('refuses in the rule itself: outside finance, and on a blocked launch', () => {
    const glow = lineNamed(GLOW_PURE);
    const base = { requests: edb.intakeRequests, actorId: 'STK-O04', actorName: 'Regional Retail Manager, India', people: routablePeople(PACK), limit };
    for (const role of ['Regional Retail Manager', 'Trade Marketing Specialist', 'Corporate Event Manager', 'VP of Retail', 'CMO', 'Brand Manager'] as AppRole[]) {
      const refused = approvePlanLine(lineNamed(SILK_HAIR), { ...base, actorRole: role, rights: planningRights(role), launchBlock: null });
      expect(refused.ok, role).toBe(false);
    }
    const blocked = approvePlanLine(glow, { ...base, actorId: analystId, actorName: ANALYST, actorRole: 'Finance Analyst', rights: planningRights('Finance Analyst'), launchBlock: launchBlockOf(requestOf(glow), launch) });
    expect(blocked).toEqual({ ok: false, error: BLOCKED });
  });

  it('takes the analyst first and the CFO above the limit, recording who and when, and tells each next person', () => {
    const silk = lineNamed(SILK_HAIR);
    expect(silk.planned).toBeGreaterThan(limit);
    const context = { requests: edb.intakeRequests, launchBlock: null, people: routablePeople(PACK), limit };

    /* The CFO does not go first. */
    const early = approvePlanLine(silk, { ...context, rights: planningRights('Executive'), actorRole: 'Executive', actorId: cfoId, actorName: CFO });
    expect(early).toEqual({ ok: false, error: `Waiting on ${ANALYST}` });

    const first = approvePlanLine(silk, { ...context, rights: planningRights('Finance Analyst'), actorRole: 'Finance Analyst', actorId: analystId, actorName: ANALYST });
    if (first.ok === false) throw new Error(first.error);
    expect(first.funded).toBe(false);
    expect(first.patch).toEqual({ financeApprovedBy: analystId, financeApprovedAt: DEMO_NOW_ISO });
    expect(first.notices.map((n) => n.recipientStakeholderId)).toEqual([cfoId]);
    expect(first.notices[0].message).toBe(`Plan line ${SILK_HAIR} (${fmtCurrency(silk.planned)}) was approved by ${ANALYST} on ${fmtDate(DEMO_NOW_ISO)} and is waiting on your approval as CFO (above ${fmtCurrency(limit)}).`);

    const waiting = { ...silk, ...first.patch };
    expect(approvePlanLine(waiting, { ...context, rights: planningRights('Finance Analyst'), actorRole: 'Finance Analyst', actorId: analystId, actorName: ANALYST }))
      .toEqual({ ok: false, error: `Waiting on CFO (${CFO})` });
    const funded = approvePlanLine(waiting, { ...context, rights: planningRights('Executive'), actorRole: 'Executive', actorId: cfoId, actorName: CFO });
    if (funded.ok === false) throw new Error(funded.error);
    expect(funded.patch).toEqual({ budgetApproved: true, budgetApprovedBy: cfoId, budgetApprovedAt: DEMO_NOW_ISO });
    expect(funded.toast).toBe(`${silk.id} funded`);
    const byRecipient = new Map(funded.notices.map((n) => [n.recipientStakeholderId, n.message]));
    expect([...byRecipient.keys()].sort()).toEqual([requestOf(silk).ownerStakeholderId, cmoId].sort());
    expect(byRecipient.get(cmoId)).toBe(`Plan line ${SILK_HAIR} (${fmtCurrency(silk.planned)}) approved by ${CFO} on ${fmtDate(DEMO_NOW_ISO)}.`);
    expect(byRecipient.get(requestOf(silk).ownerStakeholderId)).toBe(`Your plan line ${SILK_HAIR} is funded (${fmtCurrency(silk.planned)}), approved by ${CFO} on ${fmtDate(DEMO_NOW_ISO)}.`);
    expect(funded.notices.every((n) => n.id.startsWith('NTF-PLN-'))).toBe(true);
  });

  it('shows the Regional Retail Manager "Awaiting finance" and no button', () => {
    mountPage(PlanningPage, '/planning', 'Regional Retail Manager');
    openTab('Budget');
    expect(screen.queryByRole('button', { name: 'Approve line' })).toBeNull();
    expect(screen.getAllByText('Awaiting finance').length).toBeGreaterThan(0);
    expect(screen.queryByText(BLOCKED)).toBeNull();
  });

  it('lets the Finance Analyst approve a clear line through the confirm, then the CFO fund it; Glow Pure and Silk Hair stay blocked', () => {
    mountPage(PlanningPage, '/planning', 'Finance Analyst');
    openTab('Budget');
    expect(within(rowWith(GLOW_PURE)).getByText(BLOCKED)).toBeTruthy();
    expect(within(rowWith(GLOW_PURE)).queryByRole('button', { name: 'Approve line' })).toBeNull();
    /* The same rule /finance applies: a finance line with no category takes no money. */
    expect(within(rowWith(SILK_HAIR)).getByText(NO_CATEGORY)).toBeTruthy();

    const media = lineNamed(RETAIL_MEDIA);
    fireEvent.click(within(rowWith(RETAIL_MEDIA)).getByRole('button', { name: 'Approve line' }));
    const dialog = screen.getByTestId('decision-confirm');
    expect(dialog).toHaveTextContent(`Approve plan line ${RETAIL_MEDIA}, ${fmtCurrency(media.planned)}?`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(within(rowWith(RETAIL_MEDIA)).getByText('Awaiting CFO')).toBeTruthy();
    expect(storedRows<PlanLine>('planning.planLines').find((l) => l.id === media.id)).toMatchObject({ budgetApproved: false, financeApprovedBy: analystId });
    expect(storedRows<Notification>('notifications').filter((n) => n.id.startsWith(`NTF-PLN-ASK-${media.id}-`)).map((n) => n.recipientStakeholderId)).toEqual([cfoId]);

    cleanup();
    mountPage(PlanningPage, '/planning', 'Executive');
    openTab('Budget');
    fireEvent.click(within(rowWith(RETAIL_MEDIA)).getByRole('button', { name: 'Approve line' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(within(rowWith(RETAIL_MEDIA)).getByText('Approved')).toBeTruthy();
    expect(storedRows<PlanLine>('planning.planLines').find((l) => l.id === media.id)).toMatchObject({ budgetApproved: true, budgetApprovedBy: cfoId, financeApprovedBy: analystId });
    const notices = storedRows<Notification>('notifications').filter((n) => n.id.startsWith(`NTF-PLN-${media.id}-`));
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([requestOf(media).ownerStakeholderId, cmoId].sort());
  });
});
