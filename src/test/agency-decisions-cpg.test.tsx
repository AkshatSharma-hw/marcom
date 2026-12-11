/**
 * AGY-002 and AGY-003 on Meridian. An outcome fee is confirmed and released by the
 * agency's own manager (and the CMO on a major partner), the release asks first and tells
 * the people accountable for the money. The agency manager's review is closed by its
 * assignee or the CMO, with the outcome kept on the task and the assignee told.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgencyTaskWatcher } from '@/components/agencies/AgencyTaskWatcher';
import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  AGENCY_COLLECTIONS, AGENCY_EDIT_ROLES, CONTRACT_EDIT_ROLES, MAJOR_PARTNER_ROLES, alertIdOf, canCompleteManagerTask,
  canDecideFee, completeManagerTask, confirmOutcome, feeAmountText, feeCellRef, getAgenciesSeed, managerTaskList, releaseFee,
  releaseNotices, reviewTaskId, scorecardContextFor, taskDoneNoticeId, taskDoneText,
  type AgencyFee, type AgencyManagerTask, type AgencyRecord,
} from '@/data/enterprise/agencies';
import { getEnterpriseDB } from '@/data/enterprise';
import { cellFor, currencyOf } from '@/data/enterprise/scorecard';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canDo } from '@/lib/rbac';
import AgenciesPage from '@/pages/AgenciesPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};

const admin = byName('Marketing Technology Admin');
const manager = byName('Campaign Manager, Meridian Marketing');
const cmo = byName('Chief Marketing Officer');
const finance = byName('Marketing Finance Analyst');
const accountDirector = byName('Account Director, Saltmarsh Creative');

const seed = getAgenciesSeed(PACK);
const saltmarsh = seed.records.find((r) => r.name === 'Saltmarsh Creative') as AgencyRecord;
const rioVerde = seed.records.find((r) => r.name === 'Rio Verde Comunicação') as AgencyRecord;
/* Saltmarsh's held outcome fee, the one awaiting a decision. It was set on "Pipeline created"
 * until STRAT-005 took the CRM pipeline measures out of Meridian's dictionary. */
const outcomeFee = seed.fees.find((f) => f.agencyId === saltmarsh.id && f.submittedValue !== null && !f.confirmedAt) as AgencyFee;
const ctx = scorecardContextFor(PACK);
const currency = currencyOf([outcomeFee.brandId], getEnterpriseDB(PACK));
const amount = feeAmountText(outcomeFee, currency);

describe('AGY-002 and AGY-003: the rules', () => {
  it('runs on Meridian, where Saltmarsh Creative is a major partner owned by the Campaign Manager', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(saltmarsh).toMatchObject({ majorPartner: true, ownerStakeholderId: manager.id });
    expect(rioVerde).toMatchObject({ majorPartner: false, ownerStakeholderId: manager.id });
    expect(outcomeFee).toBeDefined();
    // Meridian reports in euros: the amount reads as on the fee's row, never a hard-coded currency.
    expect(amount).toMatch(/^€\d/);
  });

  it('XC-020: takes the Platform Admin off every agency write list, and the role matrix agrees', () => {
    for (const list of [AGENCY_EDIT_ROLES, CONTRACT_EDIT_ROLES, MAJOR_PARTNER_ROLES]) expect(list).not.toContain('Platform Admin');
    for (const action of ['create', 'edit', 'approve'] as const) expect(canDo('Platform Admin', 'agencies', action)).toBe(false);
  });

  it('lets the agency manager decide a fee, and the CMO only on a major partner', () => {
    const asPerson = (p: { id: string; role: string }) => ({ role: p.role, stakeholderId: p.id }) as Parameters<typeof canDecideFee>[1];
    expect(canDecideFee(saltmarsh, asPerson(manager))).toBe(true);
    expect(canDecideFee(saltmarsh, asPerson(cmo))).toBe(true);
    expect(canDecideFee(rioVerde, asPerson(cmo))).toBe(false);
    expect(canDecideFee(saltmarsh, asPerson(admin))).toBe(false);
    expect(canDecideFee(saltmarsh, asPerson(finance))).toBe(false);
    // Holding the manager's role is not owning the agency.
    expect(canDecideFee(saltmarsh, { role: 'Campaign Manager', stakeholderId: 'STK-OTHER' })).toBe(false);
  });

  it('refuses a confirm or a release from the Platform Admin in the rule itself', () => {
    const cell = cellFor(ctx, feeCellRef(outcomeFee));
    const asAdmin = { role: 'Platform Admin', stakeholderId: admin.id } as const;
    expect(confirmOutcome(outcomeFee, saltmarsh, cell, asAdmin)).toEqual({ ok: false, reason: 'Only the agency manager or the CMO can confirm this outcome.' });
    const confirmed = { ...outcomeFee, confirmedByStakeholderId: manager.id, confirmedAt: DEMO_NOW_ISO };
    expect(releaseFee(confirmed, saltmarsh, cell, 'up', asAdmin)).toEqual({ ok: false, reason: 'Only the agency manager or the CMO, procurement or the Marketing Finance Analyst can release this fee.' });
    expect(releaseFee(confirmed, rioVerde, cell, 'up', { role: 'CMO', stakeholderId: cmo.id })).toEqual({ ok: false, reason: 'Only the agency manager, procurement or the Marketing Finance Analyst can release this fee.' });
    /* Report R30: the manager confirmed the outcome, so the manager does not also release it. */
    expect(releaseFee(confirmed, saltmarsh, cell, 'up', { role: 'Campaign Manager', stakeholderId: manager.id })).toMatchObject({ ok: false });
    expect(releaseFee(confirmed, saltmarsh, cell, 'up', { role: 'CMO', stakeholderId: cmo.id }, 'T', ' Paid on the Q3 run ')).toEqual({
      ok: true, patch: { releasedByStakeholderId: cmo.id, releasedAt: 'T', releaseNote: 'Paid on the Q3 run' },
    });
  });

  it('tells the agency manager, the Finance Analyst and the Account Director, and not the person releasing', () => {
    const byCmo = releaseNotices({ fee: outcomeFee, record: saltmarsh, currency, people, actor: { id: cmo.id, name: cmo.name } });
    expect(byCmo.map((n) => n.recipientStakeholderId)).toEqual([manager.id, finance.id, accountDirector.id]);
    expect(byCmo[0]).toMatchObject({
      subjectEntity: 'Agency', subjectId: saltmarsh.id, read: false,
      message: `${outcomeFee.label} for Saltmarsh Creative was released by ${cmo.name} on Oct 31, 2026: ${amount}.`,
    });
    const byManager = releaseNotices({ fee: outcomeFee, record: saltmarsh, currency, people, actor: { id: manager.id, name: manager.name } });
    expect(byManager.map((n) => n.recipientStakeholderId)).toEqual([finance.id, accountDirector.id]);
  });

  it('lets the assignee and the CMO close a manager task, with an outcome, and nobody else', () => {
    const task: AgencyManagerTask = {
      id: reviewTaskId(rioVerde.id, '2026-Q3'), agencyId: rioVerde.id, kind: 'Scorecard review', title: 'Review Rio Verde Comunicação: 2026-Q3 scored 45.6',
      assigneeStakeholderId: manager.id, dueOn: '2026-11-14', status: 'Open', raisedAt: DEMO_NOW_ISO,
    };
    expect(canCompleteManagerTask(task, { role: 'Platform Admin', stakeholderId: admin.id })).toBe(false);
    expect(canCompleteManagerTask(task, { role: 'CMO', stakeholderId: cmo.id })).toBe(true);
    expect(canCompleteManagerTask(task, { role: 'Campaign Manager', stakeholderId: manager.id })).toBe(true);
    const base = { task, notifications: [{ id: alertIdOf(task.id), read: false }] };
    expect(completeManagerTask({ ...base, actor: { role: 'Platform Admin', stakeholderId: admin.id }, actorName: admin.name, note: 'Closing it out now.' }).ok).toBe(false);
    expect(completeManagerTask({ ...base, actor: { role: 'CMO', stakeholderId: cmo.id }, actorName: cmo.name, note: '' })).toMatchObject({ ok: false, reason: expect.stringMatching(/Give a reason/) });

    const byCmo = completeManagerTask({ ...base, actor: { role: 'CMO', stakeholderId: cmo.id }, actorName: cmo.name, note: 'Keep them for one more quarter' });
    expect(byCmo).toMatchObject({
      ok: true,
      patch: { status: 'Done', outcomeNote: 'Keep them for one more quarter', doneByStakeholderId: cmo.id },
      readIds: [alertIdOf(task.id)],
    });
    expect(byCmo.ok && byCmo.notifications).toEqual([expect.objectContaining({
      id: taskDoneNoticeId(task.id), recipientStakeholderId: manager.id,
      message: `${task.title} was marked done by ${cmo.name} on Oct 31, 2026: Keep them for one more quarter.`,
    })]);
    const byAssignee = completeManagerTask({ ...base, actor: { role: 'Campaign Manager', stakeholderId: manager.id }, actorName: manager.name, note: 'Exit agreed with procurement.' });
    expect(byAssignee.ok && byAssignee.notifications).toEqual([]);
    expect(taskDoneText(task, rioVerde.name)).toBe('Review Rio Verde Comunicação marked done');
  });

  it('still lets the Platform Admin read every manager task', () => {
    const tasks = [{ assigneeStakeholderId: manager.id }, { assigneeStakeholderId: 'STK-X' }] as AgencyManagerTask[];
    expect(managerTaskList(tasks, { role: 'Platform Admin', stakeholderId: admin.id })).toHaveLength(2);
  });

});

describe('AGY-002 and AGY-003 on /agencies', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
  const feeRow = () =>
    screen.getAllByTestId('agencies-fees-row').find((r) => r.getAttribute('data-row-id') === outcomeFee.id) as HTMLElement;
  const watchers = (
    <>
      <AgencyTaskWatcher />
      <NotificationPopover />
    </>
  );
  const openBell = () => fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));

  it('gives the Marketing Technology Admin no "Confirm outcome", "Release" or "Mark done"', async () => {
    signIn(admin.id);
    mountPage(AgenciesPage, '/agencies?tab=fees', 'Platform Admin', watchers);
    await screen.findAllByTestId('agencies-fees-row');
    expect(within(feeRow()).getByText('Held')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Confirm outcome/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Release/ })).toBeNull();
    cleanup();

    signIn(admin.id);
    mountPage(AgenciesPage, '/agencies?tab=tasks', 'Platform Admin', watchers);
    await waitFor(() => expect(screen.getAllByTestId('agencies-tasks-row').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /^Mark done/ })).toBeNull();
  });

  it('as the Campaign Manager confirming and the CMO releasing (R30), Release asks with the amount, and the Finance Analyst and Account Director are told', async () => {
    signIn(manager.id);
    mountPage(AgenciesPage, '/agencies?tab=fees', 'Campaign Manager', watchers);
    await screen.findAllByTestId('agencies-fees-row');
    fireEvent.click(within(feeRow()).getByRole('button', { name: `Confirm outcome for ${outcomeFee.label}` }));
    expect(within(feeRow()).getByText('Payable')).toBeInTheDocument();
    /* Report R30: the Campaign Manager confirmed the outcome, so the CMO (Saltmarsh is a major partner) releases it. */
    cleanup();
    signIn(cmo.id);
    mountPage(AgenciesPage, '/agencies?tab=fees', 'CMO', watchers);
    await screen.findAllByTestId('agencies-fees-row');
    fireEvent.click(within(feeRow()).getByRole('button', { name: `Release ${outcomeFee.label}` }));

    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Release ${amount} to Saltmarsh Creative for ${outcomeFee.label}?`);
    expect(confirm).toHaveTextContent('This records the payment decision.');
    // Nothing moves until it is confirmed.
    expect(storedRows<AgencyFee>(AGENCY_COLLECTIONS.fees).find((f) => f.id === outcomeFee.id)?.releasedAt ?? '').toBe('');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(within(feeRow()).getByText('Released')).toBeInTheDocument());

    const line = `${outcomeFee.label} for Saltmarsh Creative was released by ${cmo.name} on Oct 31, 2026: ${amount}.`;
    const notices = storedRows<Notification>('notifications').filter((n) => n.message === line);
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([manager.id, finance.id, accountDirector.id].sort());
    cleanup();

    for (const [person, role] of [[finance, 'Finance Analyst'], [accountDirector, 'Agency User']] as const) {
      signIn(person.id);
      mountPage(() => null, '/', role, <NotificationPopover />);
      openBell();
      expect(await screen.findByText(line)).toBeInTheDocument();
      cleanup();
    }
  });

  it('as the CMO, Mark done asks for the outcome, tells the Campaign Manager and clears their open item', async () => {
    const success = vi.spyOn(toast, 'success');
    signIn(cmo.id);
    mountPage(AgenciesPage, '/agencies?tab=tasks', 'CMO', watchers);
    const review = await waitFor(() => {
      const found = screen.getAllByTestId('agencies-tasks-row').find((r) => /^AGT-REVIEW-/.test(r.getAttribute('data-row-id') ?? ''));
      expect(found).toBeDefined();
      return found as HTMLElement;
    });
    const taskId = review.getAttribute('data-row-id') as string;
    const title = storedRows<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks).find((t) => t.id === taskId)?.title as string;
    expect(title).toMatch(/^Review Rio Verde Comunicação: .* below the exit threshold of 60$/);
    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id === alertIdOf(taskId))).toBe(true));

    fireEvent.click(within(review).getByRole('button', { name: /^Mark done/ }));
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('Mark the review done?');
    expect(confirm).toHaveTextContent('What did the review decide?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark done' }));
    // The outcome is required: nothing is closed without one.
    expect(within(confirm).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks).find((t) => t.id === taskId)?.status).toBe('Open');
    fireEvent.change(within(confirm).getByLabelText(/Outcome/), { target: { value: 'Keep them on a 90-day improvement plan' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark done' }));

    expect(success).toHaveBeenCalledWith('Review Rio Verde Comunicação marked done');
    expect(storedRows<AgencyManagerTask>(AGENCY_COLLECTIONS.tasks).find((t) => t.id === taskId)).toMatchObject({
      status: 'Done', outcomeNote: 'Keep them on a 90-day improvement plan', doneByStakeholderId: cmo.id,
    });
    const stored = storedRows<Notification>('notifications');
    expect(stored.find((n) => n.id === alertIdOf(taskId))?.read).toBe(true);
    const line = `${title} was marked done by ${cmo.name} on Oct 31, 2026: Keep them on a 90-day improvement plan.`;
    expect(stored.find((n) => n.id === taskDoneNoticeId(taskId))).toMatchObject({ recipientStakeholderId: manager.id, message: line, read: false });
    cleanup();

    signIn(manager.id);
    mountPage(() => null, '/', 'Campaign Manager', <NotificationPopover />);
    openBell();
    expect(await screen.findByText(line)).toBeInTheDocument();
    const unread = storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === manager.id && !n.read);
    expect(unread.map((n) => n.id)).not.toContain(alertIdOf(taskId));
  });
});
