/**
 * P1/P2 planning batch on Meridian: PLAN-004 (a lead clears a request from their team on its
 * Intake row; others read requests they do not own), PLAN-009 (a new request is owned by its
 * requester), PLAN-010 (persona-adaptation tasks sit with the Campaign Manager), PLAN-011 (a
 * change to a line that books media is reviewed by the Paid Media Manager first) and PLAN-013
 * (a change decision is confirmed, told to the requester, and an applied change to finance).
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { leadReviewFor } from '@/data/enterprise/orgApproval';
import {
  canEditRequest, changeAwaitsReview, changeDecisionNotices, decideChangeRequest, emptyIntakeForm, getPlanningSeed, planningRights,
  reviewChangeRequest, type ChangeRequest, type PlanRequest,
} from '@/data/enterprise/planning';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { fmtDate } from '@/lib/format';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const personOf = (role: string) => people.find((p) => p.role === role) as (typeof people)[number];
const seed = getPlanningSeed(PACK);
const seedRequests = getEnterpriseDB(PACK).intakeRequests as PlanRequest[];
const cmo = personOf('CMO');
const campaignManager = personOf('Campaign Manager');
const analyst = personOf('Finance Analyst');
const rrm = personOf('Regional Retail Manager');
const paidMedia = personOf('Paid Media Manager');
const CHG1 = seed.changeRequests.find((c) => c.id === 'CHG-001') as ChangeRequest;
const CHG2 = seed.changeRequests.find((c) => c.id === 'CHG-002') as ChangeRequest;

const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const rowWith = (text: string) => screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;
const notices = () => storedRows<Notification>('notifications');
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

describe('PLAN-004: first review on the Intake row, read-only for everyone else', () => {
  /* A Visual Merchandiser's India request: its lead on the org chart is the Regional Retail Manager. */
  const coordinator = personOf('Visual Merchandiser');
  const base = seedRequests[0];
  const review = leadReviewFor(coordinator, base.brandId, people, DEMO_NOW_ISO);
  const india: PlanRequest = {
    /* Report R59: requests carry a market; this one is India's. */
    ...base, id: 'REQ-091', name: 'India festive display', status: 'Submitted', locked: false, regionIds: ['REG-IN'],
    ownerStakeholderId: coordinator.id, requesterStakeholderId: coordinator.id, leadReview: review ?? undefined,
  };

  it('routes the merchandiser\'s request to the Regional Retail Manager', () => {
    expect(review).toMatchObject({ leadRole: 'Regional Retail Manager', leadStakeholderId: rrm.id, state: 'Waiting' });
  });

  it('as Regional Retail Manager the request shows Approve / Send back; approving moves it to the CMO', () => {
    storeRows('intakeRequests', [india, ...seedRequests]);
    mountPage(PlanningPage, '/planning', 'Regional Retail Manager');
    const row = within(rowWith('India festive display'));
    expect(row.getByRole('button', { name: 'Send back' })).toBeTruthy();
    fireEvent.click(row.getByRole('button', { name: 'Approve' }));
    confirm('Approve');
    const stored = storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-091');
    expect(stored?.leadReview).toMatchObject({ state: 'Approved', decidedBy: rrm.id });
    expect(stored?.status).toBe('Submitted');
    expect(notices().some((n) => n.recipientStakeholderId === cmo.id && n.message.includes('India festive display'))).toBe(true);
    /* The row now waits on the CMO, who keeps the final decision. */
    expect(within(rowWith('India festive display')).queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('a send-back needs a reason and reaches the requester', () => {
    storeRows('intakeRequests', [india, ...seedRequests]);
    mountPage(PlanningPage, '/planning', 'Regional Retail Manager');
    fireEvent.click(within(rowWith('India festive display')).getByRole('button', { name: 'Send back' }));
    confirm('Send back', 'Split the display cost per store.');
    expect(storedRows<PlanRequest>('intakeRequests').find((r) => r.id === 'REQ-091')?.leadReview).toMatchObject({ state: 'Changes requested', note: 'Split the display cost per store.' });
    expect(notices().some((n) => n.recipientStakeholderId === coordinator.id && n.message.includes('Split the display cost per store.'))).toBe(true);
  });

  it('opening another person\'s request is read-only: only the requester and the CMO change it', () => {
    const other = seedRequests.find((r) => r.status === 'Submitted' && r.requesterStakeholderId !== rrm.id && r.ownerStakeholderId !== rrm.id) as PlanRequest;
    expect(other).toBeDefined();
    expect(canEditRequest(other, planningRights('Regional Retail Manager'), rrm.id)).toBe(false);
    expect(canEditRequest(other, planningRights('Campaign Manager'), 'STK-NOBODY')).toBe(false);
    expect(canEditRequest(other, planningRights('CMO'), cmo.id)).toBe(true);
    /* Report R59: requests carry their market, so the one opened here is an India request the regional lead can see. */
    storeRows('intakeRequests', seedRequests.map((r) => (r.id === other.id ? { ...r, regionIds: ['REG-IN'] } : r)));
    mountPage(PlanningPage, '/planning', 'Regional Retail Manager');
    fireEvent.click(screen.getByRole('button', { name: other.name }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(dialog.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
    expect((document.getElementById('req-name') as HTMLInputElement).closest('fieldset')?.disabled).toBe(true);
  });
});

describe('PLAN-009: a new request is owned by its requester', () => {
  it('defaults the owner to the person raising it, not the first person in the list', () => {
    expect(emptyIntakeForm('STK-042').ownerStakeholderId).toBe('STK-042');
    mountPage(PlanningPage, '/planning', 'CMO');
    fireEvent.click(screen.getAllByRole('button', { name: /New request/ })[0]);
    const owner = within(screen.getByRole('dialog')).getAllByRole('combobox').find((c) => c.id === 'req-owner') as HTMLElement;
    expect(owner).toHaveTextContent(`${cmo.name}, CMO`);
  });
});

describe('PLAN-010: persona-adaptation tasks sit with the Campaign Manager', () => {
  it('assigns the "Adapt the plan for …" tasks to Campaign Manager, Meridian Marketing, except where the brand has an Assistant Brand Manager (EXEC-004)', () => {
    const adapt = getExecutionSeed(PACK).tasks.filter((t) => t.title.startsWith('Adapt the plan for'));
    expect(adapt.length).toBeGreaterThan(0);
    const brandOfTask = (t: (typeof adapt)[number]) => db.campaigns.find((c) => c.id === t.campaignId)?.brandId ?? '';
    const assistantOf = (brandId: string) => routablePeople(PACK).find((s) => s.role === 'Assistant Brand Manager' && s.brandIds.includes(brandId))?.id;
    const plain = adapt.filter((t) => !assistantOf(brandOfTask(t)));
    expect(plain.length).toBeGreaterThan(0);
    expect(new Set(plain.map((t) => t.ownerStakeholderId))).toEqual(new Set([campaignManager.id]));
    for (const t of adapt.filter((x) => assistantOf(brandOfTask(x)))) expect(t.ownerStakeholderId).toBe(assistantOf(brandOfTask(t)));
    expect(campaignManager.name).toBe('Campaign Manager, Meridian Marketing');
    expect(adapt.some((t) => t.title === 'Adapt the plan for PER-001')).toBe(false);
    const internalComms = db.stakeholders.find((s) => s.role === 'Internal Comms Manager')?.id;
    expect(adapt.some((t) => t.ownerStakeholderId === internalComms)).toBe(false);
  });
});

describe('PLAN-011: the Paid Media Manager reviews a change to media weight before the CMO', () => {
  it('seeds CHG-001 (a line with media booked) with the Paid Media Lead as reviewer; CHG-002 has none', () => {
    expect(paidMedia.name).toBe('Paid Media Lead, Meridian');
    expect(CHG1).toMatchObject({ reviewerStakeholderId: paidMedia.id, approverStakeholderId: cmo.id, status: 'Requested' });
    expect(CHG2.reviewerStakeholderId).toBeUndefined();
    expect(changeAwaitsReview(CHG1)).toBe(true);
  });

  it('holds the CMO until the review, and only the reviewer reviews; a rejection needs a reason', () => {
    expect(decideChangeRequest(CHG1, 'Approved', cmo.id)).toEqual({ ok: false, error: 'Waiting on the media review first.' });
    expect(reviewChangeRequest(CHG1, 'Approved', cmo.id).ok).toBe(false);
    expect(reviewChangeRequest(CHG1, 'Rejected', paidMedia.id)).toEqual({ ok: false, error: 'Give the reason for rejecting.' });
    const passed = reviewChangeRequest(CHG1, 'Approved', paidMedia.id);
    if (passed.ok === false) throw new Error(passed.error);
    const reviewed = { ...CHG1, ...passed.patch };
    expect(changeAwaitsReview(reviewed)).toBe(false);
    expect(decideChangeRequest(reviewed, 'Approved', cmo.id).ok).toBe(true);
  });

  it('shows "Reviewer: Paid Media Lead, Meridian" on CHG-001 before the CMO, who waits on it', () => {
    mountPage(PlanningPage, '/planning', 'CMO');
    openTab('Annual plan');
    const row = within(screen.getByText('CHG-001').closest('tr') as HTMLElement);
    expect(row.getByText('Reviewer: Paid Media Lead, Meridian')).toBeTruthy();
    expect(row.getByText('Waiting on Paid Media Lead, Meridian')).toBeTruthy();
    expect(row.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});

describe('PLAN-013: a change decision is confirmed and told; applying it tells finance', () => {
  const reviewed: ChangeRequest = { ...CHG1, reviewedAt: DEMO_NOW_ISO, reviewNote: '' };

  it('as CMO Approve opens the confirm, then the Campaign Manager is asked to apply it; Apply tells the Finance Analyst', () => {
    storeRows('planning.changeRequests', [reviewed, CHG2]);
    mountPage(PlanningPage, '/planning', 'CMO');
    openTab('Annual plan');
    fireEvent.click(within(screen.getByText('CHG-001').closest('tr') as HTMLElement).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByTestId('decision-confirm');
    expect(dialog).toHaveTextContent('Approve CHG-001?');
    expect(dialog).toHaveTextContent('Sparkle Dish Multi-buy Season — India');
    expect(dialog).toHaveTextContent('Campaign Manager, Meridian Marketing then applies it.');
    confirm('Approve');
    expect(storedRows<ChangeRequest>('planning.changeRequests').find((c) => c.id === 'CHG-001')).toMatchObject({ status: 'Approved', decidedAt: DEMO_NOW_ISO });
    const asked = notices().find((n) => n.id.startsWith('NTF-CHG-CHG-001-') && n.recipientStakeholderId === campaignManager.id);
    expect(asked?.message).toMatch(new RegExp(`^CHG-001 was approved by Chief Marketing Officer, Meridian on ${fmtDate(DEMO_NOW_ISO)}\\. Apply it to move Sparkle Dish Multi-buy Season — India to €`));

    cleanup();
    mountPage(PlanningPage, '/planning', 'Campaign Manager');
    openTab('Annual plan');
    fireEvent.click(within(screen.getByText('CHG-001').closest('tr') as HTMLElement).getByRole('button', { name: 'Apply' }));
    expect(storedRows<ChangeRequest>('planning.changeRequests').find((c) => c.id === 'CHG-001')?.status).toBe('Applied');
    const told = notices().find((n) => n.recipientStakeholderId === analyst.id && n.id.startsWith('NTF-CHG-APL-CHG-001'));
    expect(told?.message).toMatch(/^CHG-001 applied: Sparkle Dish Multi-buy Season — India planned €[\d,]+ → €[\d,]+\.$/);
  });

  it('Reject needs a reason, and the requester reads it', () => {
    storeRows('planning.changeRequests', [reviewed, CHG2]);
    mountPage(PlanningPage, '/planning', 'CMO');
    openTab('Annual plan');
    fireEvent.click(within(screen.getByText('CHG-001').closest('tr') as HTMLElement).getByRole('button', { name: 'Reject' }));
    confirm('Reject');
    expect(storedRows<ChangeRequest>('planning.changeRequests').find((c) => c.id === 'CHG-001')?.status ?? 'Requested').toBe('Requested');
    confirm('Reject', 'Media weight stays flat this quarter.');
    expect(storedRows<ChangeRequest>('planning.changeRequests').find((c) => c.id === 'CHG-001')).toMatchObject({ status: 'Rejected', decisionNote: 'Media weight stays flat this quarter.' });
    expect(notices().find((n) => n.recipientStakeholderId === campaignManager.id && n.id.startsWith('NTF-CHG-'))?.message)
      .toBe(`CHG-001 was rejected by Chief Marketing Officer, Meridian on ${fmtDate(DEMO_NOW_ISO)}: Media weight stays flat this quarter.`);
  });

  it('the Paid Media Lead passes CHG-001 on and the CMO is told it is theirs', () => {
    expect(changeDecisionNotices(CHG1, 'Approved', {
      actorId: paidMedia.id, actorName: paidMedia.name, requesterName: campaignManager.name, approverName: cmo.name, note: '', reviewing: true,
    })).toMatchObject({
      toast: `CHG-001 reviewed: waiting for ${cmo.name}`,
      notices: [{ recipientStakeholderId: cmo.id, notifKind: 'approval-due' }],
    });
  });
});
