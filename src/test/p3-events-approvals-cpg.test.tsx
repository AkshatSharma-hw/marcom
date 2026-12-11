/**
 * Meridian (CPG) fix list, final round: events, approvals, accounts, the at-risk watch and
 * the crisis watcher. EVT-001, EVT-004, APPR-003, ACC-003, DASH-002, CAMP-006 and LIST-003.
 * Each Check is proved on the rule and, where it is about what a person sees, on the page.
 */

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { ApprovalGovWatcher } from '@/components/approvalgov/ApprovalGovWatcher';
import { accountsForViewer, plansWithAccountOwner, routablePeople } from '@/data/enterprise/access';
import {
  canEditAccount, canRunPlays, getAccountsSeed, logCustomerMeeting, playsReadOnlyLine, type AccountTouch,
} from '@/data/enterprise/accounts';
import {
  brandOwnerOf, escalatedFromLine, getApprovalGovSeed, rowForStep, stageLabelOf,
} from '@/data/enterprise/approvalGov';
import {
  EVENT_WRITE_ROLES, agendaOf, canEditEvent, canWriteEvents, eventsForViewer, getRunOfShowSeed, validateSlotDraft,
  emptySlotDraft, type RunOfShowSlot,
} from '@/data/enterprise/events';
import { getExecutionSeed } from '@/data/enterprise/execution';
import {
  breachNoticesDue, escalationWatchNotices, escalationWatcherIds, getListeningSeed, responseTimer,
} from '@/data/enterprise/listening';
import { getPackDB } from '@/data/seed';
import { campaignsAtRiskWatch } from '@/data/selectors/atRiskWatch';
import { blockerFor } from '@/data/selectors/blockerSelectors';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole } from '@/data/types';
import { campaignLateLine } from '@/lib/campaignListLabels';
import { noticeRoute } from '@/lib/notify';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import AccountsPage from '@/pages/AccountsPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import BoardPackPage from '@/pages/BoardPackPage';
import CommandCenter from '@/pages/CommandCenter';
import EventDetail from '@/pages/EventDetail';
import EventsPage from '@/pages/EventsPage';
import ListeningPage from '@/pages/ListeningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const db = getPackDB('cpg');
const people = routablePeople('cpg');
const person = (name: string) => people.find((p) => p.name === name) as (typeof people)[number];
const text = () => document.body.textContent ?? '';

const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, role: AppRole, userId: string, extra?: Parameters<typeof mountPage>[3]) => {
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page, path, role, extra);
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
/* EVT-001                                                             */
/* ------------------------------------------------------------------ */

const eventExec = person('Event Executive, Enterprise Marketing');
const tradeEvents = person('Trade Events Manager, Meridian');
const fieldTeam = person('Field and Store Team, India Modern Trade');
const salesExec = person('Sales Executive, India Modern Trade');
const vpRetail = person('VP of Retail, Meridian');

describe('EVT-001: event roles create and edit events and run an editable run of show', () => {
  it('New event and Edit event belong to the Event Executive, the Trade Events Manager and the Campaign Manager', () => {
    for (const role of ['Event Executive', 'Corporate Event Manager', 'Campaign Manager'] as AppRole[]) {
      expect(canWriteEvents(role), role).toBe(true);
      expect(MODULE_RIGHTS.events.create, role).toContain(role);
      expect(MODULE_RIGHTS.events.edit, role).toContain(role);
    }
    expect(canWriteEvents('VP of Retail' as AppRole)).toBe(false);
    expect(EVENT_WRITE_ROLES).not.toContain('VP of Retail');
    /* In its scope: an event on a brand the person does not hold is not theirs to edit. */
    expect(canEditEvent('Event Executive' as AppRole, { brandIds: ['BRD-001'] }, { campaignId: 'CMP-006' }, 'BRD-005')).toBe(false);
    expect(canEditEvent('Event Executive' as AppRole, { brandIds: ['BRD-005'] }, { campaignId: 'CMP-006' }, 'BRD-005')).toBe(true);
  });

  it('a slot needs a time, an activity on one of the event days and an owner', () => {
    const event = db.events.find((e) => e.id === 'EVT-005')!;
    const errors = validateSlotDraft({ ...emptySlotDraft(event), time: '25:00' }, event);
    expect(Object.keys(errors).sort()).toEqual(['activity', 'ownerStakeholderId', 'time']);
    expect(validateSlotDraft({ ...emptySlotDraft(event), time: '10:00', activity: 'Staffing', ownerStakeholderId: eventExec.id }, event)).toEqual({});
    expect(validateSlotDraft({ ...emptySlotDraft(event), date: '2027-01-01', time: '10:00', activity: 'x', ownerStakeholderId: 'x' }, event).date).toBeDefined();
  });

  it('the seeded run of show sits on the event days, in running order', () => {
    const agenda = agendaOf(getRunOfShowSeed(db.events, 'cpg'), 'EVT-005');
    const event = db.events.find((e) => e.id === 'EVT-005')!;
    expect(agenda.length).toBeGreaterThan(0);
    for (const slot of agenda) expect(slot.date >= event.startDate && slot.date <= event.endDate).toBe(true);
    expect(agenda.map((s) => `${s.date} ${s.time}`)).toEqual(agenda.map((s) => `${s.date} ${s.time}`).slice().sort());
  });

  it('Check: as Event Executive, create the 10:00 "Silk Hair sampling days staffing" slot with an owner; it persists and shows on the card', async () => {
    mountAs(EventsPage, '/events', 'Event Executive', eventExec.id);
    await screen.findByRole('button', { name: 'New event' }, { timeout: 10_000 });
    const scope = within(screen.getByRole('link', { name: 'Silk Hair sampling days' }).closest('div.p-4') as HTMLElement);
    fireEvent.click(scope.getByRole('button', { name: /Run of show \(\d+\)/ }));
    fireEvent.click(await scope.findByRole('button', { name: 'Add slot' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Start time'), { target: { value: '10:00' } });
    fireEvent.change(within(dialog).getByLabelText('Activity'), { target: { value: 'Silk Hair sampling days staffing' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add slot' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const slot = scope.getAllByTestId('run-of-show-slot').find((li) => li.textContent?.includes('Silk Hair sampling days staffing'));
    expect(slot?.textContent).toContain('10:00');
    expect(slot?.textContent).toContain(eventExec.name);
    expect(scope.getByRole('button', { name: /Run of show \(\d+\)/ }).textContent).toMatch(/Run of show \(4\)/);
    await waitFor(() =>
      expect(storedRows<RunOfShowSlot>('events.runOfShow').some((s) => s.eventId === 'EVT-005' && s.time === '10:00' && s.ownerStakeholderId === eventExec.id)).toBe(true),
    );
  });

  it('New event creates an event the page lists', async () => {
    mountAs(EventsPage, '/events', 'Corporate Event Manager', tradeEvents.id);
    fireEvent.click(await screen.findByRole('button', { name: 'New event' }, { timeout: 10_000 }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Daily Fresh buyer day' } });
    fireEvent.change(within(dialog).getByLabelText('Venue'), { target: { value: 'Daily Fresh head office, Leeds' } });
    fireEvent.change(within(dialog).getByLabelText('First day'), { target: { value: '2026-12-02' } });
    fireEvent.change(within(dialog).getByLabelText('Last day'), { target: { value: '2026-12-02' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('link', { name: 'Daily Fresh buyer day' })).toBeTruthy();
  });

  it('the VP of Retail reads events: no New event, Edit event or Add slot', async () => {
    mountAs(EventsPage, '/events', 'VP of Retail', vpRetail.id);
    await screen.findAllByRole('link', { name: 'Silk Hair sampling days' }, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: 'New event' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit event' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add slot' })).toBeNull();
  });

  it('the event page shows the run of show as an agenda, without the "Not an agenda" text', async () => {
    const Detail = () => (
      <Routes>
        <Route path="/events/:id" element={<EventDetail />} />
      </Routes>
    );
    mountAs(Detail, '/events/EVT-005', 'Corporate Event Manager', tradeEvents.id);
    await screen.findByRole('button', { name: 'Edit event' }, { timeout: 10_000 });
    expect(text()).not.toContain('Not an agenda');
    expect(screen.getAllByTestId('run-of-show-slot').length).toBe(3);
    expect(text()).toContain('Campaign activities in the event window');
    expect(text()).toContain('Field and Store Team, India Modern Trade (on-site lead)');
  });
});

/* ------------------------------------------------------------------ */
/* EVT-004                                                             */
/* ------------------------------------------------------------------ */

describe('EVT-004: event owners and staff are the people who run them', () => {
  it('the Trade Events Manager owns the trade events; the field team leads the sampling days on site', () => {
    const owner = (id: string) => db.events.find((e) => e.id === id)?.ownerStakeholderId;
    for (const id of ['EVT-002', 'EVT-003', 'EVT-005']) expect(owner(id), id).toBe(tradeEvents.id);
    expect(db.events.find((e) => e.id === 'EVT-005')?.staff).toEqual([{ stakeholderId: fieldTeam.id, role: 'On-site lead' }]);
    expect(eventsForViewer(db.events, 'Field and Store Team' as AppRole, fieldTeam.id).map((e) => e.id)).toEqual(['EVT-005']);
    expect(eventsForViewer(db.events, 'Sales Executive' as AppRole, salesExec.id).map((e) => e.id).sort()).toEqual(['EVT-002', 'EVT-003']);
  });

  it('Check: as Field and Store Team, Events lists Silk Hair sampling days with "on-site lead"', async () => {
    mountAs(EventsPage, '/events', 'Field and Store Team', fieldTeam.id);
    await screen.findByRole('link', { name: 'Silk Hair sampling days' }, { timeout: 10_000 });
    const names = screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/events/')).map((a) => a.textContent);
    expect(names).toEqual(['Silk Hair sampling days']);
    expect(screen.getByTestId('event-staff').textContent).toMatch(/on-site lead/);
  });

  it('Check: as Sales Executive, only trade events', async () => {
    mountAs(EventsPage, '/events', 'Sales Executive', salesExec.id);
    await screen.findByRole('link', { name: 'Retail trade show' }, { timeout: 10_000 });
    const names = screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/events/')).map((a) => a.textContent).sort();
    expect(names).toEqual(['Festive in-store activation', 'Retail trade show']);
    expect(text()).toContain('Accounts: Daily Fresh Grocers, ValuePoint Discount');
  });
});

/* ------------------------------------------------------------------ */
/* APPR-003                                                            */
/* ------------------------------------------------------------------ */

const ceo = person('Chief Executive, Meridian Consumer Group');
const counsel = person('Claims Counsel, Enterprise Legal');

describe('APPR-003: asset brand approvals route to brand owners; the CEO gets only escalations', () => {
  it('no chain or seeded step is routed to the Chief Executive', () => {
    const seed = getApprovalGovSeed('cpg');
    for (const chain of seed.chains) expect(chain.reviewers.map((r) => r.stakeholderId), chain.id).not.toContain(ceo.id);
    for (const item of seed.items) expect(item.steps.map((s) => s.reviewerStakeholderId), item.id).not.toContain(ceo.id);
    /* The brand step is the brand's own Brand Manager, the Head of Brand only where none holds it. */
    for (const chain of seed.chains) {
      const brandStep = chain.reviewers.find((r) => r.role === 'Brand Manager');
      if (brandStep) expect(brandStep.stakeholderId, chain.id).toBe(brandOwnerOf(chain.brandId, people)?.id);
    }
    expect(brandOwnerOf('BRD-001', people)?.name).toBe('Brand Manager, Home Care');
    expect(brandOwnerOf('BRD-003', people)?.name).toBe('Head of Brand, Meridian');
  });

  it('a legal step reads "Legal review", whatever the workflow\'s last stage is', () => {
    const seed = getApprovalGovSeed('cpg');
    const item = seed.items.find((i) => i.steps.some((s) => s.role === 'Legal/Compliance Reviewer' && s.state === 'Active'))!;
    const step = item.steps.find((s) => s.role === 'Legal/Compliance Reviewer' && s.state === 'Active')!;
    expect(stageLabelOf(step)).toBe('Legal review');
    const row = rowForStep(item, step, 'WFS-003');
    const blocker = blockerFor({ ...db, approvals: [row] }, row.subjectEntity, row.subjectId);
    expect(blocker?.reason).toBe('In review · Legal review (Claims Counsel)');
  });

  it('an escalation names whose queue it came from', () => {
    const line = escalatedFromLine('APR-011', ceo.id, getApprovalGovSeed('cpg').escalations, (id) => person(people.find((p) => p.id === id)!.name).name);
    expect(line).toBe('Escalated from Chief Marketing Officer');
  });

  it('Check: the CEO queue holds only "Escalated from …" items', async () => {
    mountAs(ApprovalsInbox, '/approvals', 'Executive', ceo.id, <ApprovalGovWatcher />);
    await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    const subjects = screen.getAllByTestId('approval-subject');
    expect(subjects.length).toBeGreaterThan(0);
    for (const subject of subjects) {
      expect(subject.closest('tr')?.textContent, subject.textContent ?? '').toMatch(/Escalated from /);
    }
  });

  it('Check: the Claims Counsel row reads "Legal review"', async () => {
    mountAs(ApprovalsInbox, '/approvals', 'Legal/Compliance Reviewer', counsel.id, <ApprovalGovWatcher />);
    await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    await waitFor(() => expect(text()).toContain('Legal review (Claims Counsel)'));
    expect(text()).not.toContain('Brand approval (Claims Counsel)');
  });
});

/* ------------------------------------------------------------------ */
/* ACC-003                                                             */
/* ------------------------------------------------------------------ */

describe('ACC-003: plays, responses and customer meetings are the account owner\'s', () => {
  const csm = person('Customer Success Manager, Distributor Accounts');
  const seed = getAccountsSeed('cpg');
  const own = accountsForViewer(seed.accounts, 'Customer Success Manager' as AppRole, csm.id, 'cpg');

  it('the owner runs the plays; anyone else who edits the account reads them, with the owner named', () => {
    const account = own[0];
    expect(canRunPlays('Customer Success Manager' as AppRole, account, csm, 'cpg')).toBe(true);
    const other = people.find(
      (p) => p.id !== csm.id && !['CMO', 'Campaign Manager'].includes(p.role) && canEditAccount(p.role as AppRole, account, p, 'cpg'),
    );
    if (other) expect(canRunPlays(other.role as AppRole, account, other, 'cpg')).toBe(false);
    expect(playsReadOnlyLine(csm.name)).toBe(`Read only. Plays and responses on this account are run by the account owner, ${csm.name}.`);
    /* A seeded play on the account follows its owner. */
    const plays = plansWithAccountOwner(seed.assignments, seed.accounts, 'cpg').filter((a) => own.some((o) => o.id === a.accountId));
    for (const play of plays) expect(play.ownerStakeholderId).toBe(csm.id);
  });

  it('only the owner logs a customer meeting, with what was discussed', () => {
    const account = own[0];
    const draft = { date: TODAY, contactId: '', summary: 'Agreed the December listing review', nextStep: '' };
    expect(logCustomerMeeting(account, draft, 'STK-001', [], [], TODAY).ok).toBe(false);
    expect(logCustomerMeeting(account, { ...draft, summary: 'short' }, csm.id, [], [], TODAY).ok).toBe(false);
    const result = logCustomerMeeting(account, draft, csm.id, [], [], TODAY);
    expect(result.ok && result.touch.kind).toBe('meeting');
  });

  it('Check: as the account owner, "Log a customer meeting" records it on the account', async () => {
    const account = own[0];
    const Page = () => (
      <Routes>
        <Route path="/accounts/:id" element={<AccountRoute><AccountsPage /></AccountRoute>} />
      </Routes>
    );
    mountAs(Page, `/accounts/${account.id}`, 'Customer Success Manager', csm.id);
    fireEvent.click(await screen.findByRole('button', { name: 'Log a customer meeting' }, { timeout: 10_000 }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What was discussed'), { target: { value: 'Agreed the December listing review' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log meeting' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByTestId('customer-meetings')).toHaveTextContent('Agreed the December listing review');
    await waitFor(() =>
      expect(storedRows<AccountTouch>('accounts.touches').some((t) => t.kind === 'meeting' && t.loggedBy === csm.id && t.accountId === account.id)).toBe(true),
    );
    expect(text()).not.toContain('Read only.');
  });
});

/* ------------------------------------------------------------------ */
/* DASH-002, CAMP-006                                                  */
/* ------------------------------------------------------------------ */

describe('DASH-002 and CAMP-006: one at-risk rule for the dashboard, the board pack and the list', () => {
  const records = getExecutionSeed('cpg').records;

  it('the late campaign is on the list as red, with its late line first (RAG decision: late is red)', () => {
    const rows = campaignsAtRiskWatch(db, { brandId: 'BRD-001' }, records, TODAY);
    const late = rows.find((r) => r.campaign.id === 'CMP-001');
    expect(late?.health.rag).toBe('red');
    expect(late?.late[0]).toBe('Late: peak week Oct 14 missed');
    /* The Campaigns list flag reads the same line. */
    const campaign = db.campaigns.find((c) => c.id === 'CMP-001')!;
    expect(campaignLateLine(campaign, records.find((r) => r.id === 'CMP-001'), TODAY)).toBe(late?.late[0]);
  });

  it('Check: as Brand Manager, Home Care the card reads "2 campaigns at risk" with the late line', async () => {
    mountAs(CommandCenter, '/dashboard', 'Brand Manager', person('Brand Manager, Home Care').id);
    const heading = await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    expect(heading.textContent).toContain('2 campaigns at risk');
    expect(text()).toContain('Late: peak week Oct 14 missed');
  });

  it('Check: the Board pack risk watch counts what the Command center card counts', async () => {
    mountAs(CommandCenter, '/dashboard', 'Executive', ceo.id);
    const heading = await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    const card = Number(heading.textContent?.match(/(\d+) campaigns? at risk/)?.[1]);
    expect(card).toBeGreaterThan(0);
    cleanup();
    mountAs(BoardPackPage, '/reports', 'Executive', ceo.id);
    await screen.findAllByText(/KPI attainment/i, {}, { timeout: 10_000 });
    expect(text()).toContain(`${card} at risk in scope`);
    expect(text()).toContain('Late: peak week Oct 14 missed');
  });
});

/* ------------------------------------------------------------------ */
/* LIST-003                                                            */
/* ------------------------------------------------------------------ */

describe('LIST-003: the crisis watcher is named on crisis escalations and told of them', () => {
  const specialist = person('Social Media Specialist, Meridian');
  const crisis = getListeningSeed('cpg').escalations.filter((e) => e.crisisIncidentId === 'CRI-002');

  it('Corporate communications keeps the escalation; the Social Media Specialist watches it', () => {
    expect(crisis.length).toBeGreaterThan(0);
    for (const escalation of crisis) {
      expect(escalation.ownerStakeholderId).not.toBe(specialist.id);
      expect(escalationWatcherIds(escalation, people)).toEqual([specialist.id]);
    }
    const plain = getListeningSeed('cpg').escalations.find((e) => !e.crisisIncidentId);
    if (plain) expect(escalationWatcherIds(plain, people)).toEqual([]);
  });

  it('a new crisis escalation and a missed target reach the watcher\'s bell, opening Escalations', () => {
    const [first] = crisis;
    const [notice] = escalationWatchNotices(first, people);
    expect(notice.recipientStakeholderId).toBe(specialist.id);
    expect(notice.message).toMatch(/^New escalation under CRI-002: /);
    expect(noticeRoute(notice, 'Social Media Specialist' as AppRole)).toBe('/listening?tab=escalations');

    const breached = crisis.find((e) => responseTimer(e).state === 'breached');
    expect(breached).toBeDefined();
    const due = breachNoticesDue([breached!], [], undefined, (e) => escalationWatcherIds(e, people));
    expect(due.map((n) => n.recipientStakeholderId).sort()).toEqual([breached!.ownerStakeholderId, specialist.id].sort());
    expect(breachNoticesDue([breached!], due, undefined, (e) => escalationWatcherIds(e, people))).toEqual([]);
  });

  it('Check: as Social Media Specialist, Escalations lists Hearth Tea posts naming the crisis watcher, and Alerts shows the Hearth Tea rule', async () => {
    mountAs(ListeningPage, '/listening?tab=escalations', 'Social Media Specialist', specialist.id);
    const cards = await screen.findAllByTestId('escalation-card', {}, { timeout: 10_000 });
    const hearth = cards.filter((c) => /Hearth Tea/.test(c.textContent ?? ''));
    expect(hearth.length).toBeGreaterThan(0);
    for (const card of hearth.filter((c) => crisis.some((e) => e.id === c.getAttribute('data-row-id')))) {
      expect(within(card).getByTestId('escalation-watcher')).toHaveTextContent(`Crisis watcher: ${specialist.name}`);
    }
    cleanup();
    mountAs(ListeningPage, '/listening?tab=alerts', 'Social Media Specialist', specialist.id);
    expect(await screen.findByText("Hearth Tea 'zero added sugar' mentions: negative share", {}, { timeout: 10_000 })).toBeInTheDocument();
  });
});
