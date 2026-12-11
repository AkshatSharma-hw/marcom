/**
 * JRN-002 on Meridian (the cpg pack). A consumer journey is activated, paused, resumed and
 * republished only by the Campaign Manager; the Internal Communications Manager runs
 * employee journeys only; the PR Manager and the Platform Admin run none. Resume, Activate
 * and Publish are refused while an active incident covers the journey's brand, Resume and
 * Pause ask for a reason, and each action tells the owner, the brand's Brand Manager and,
 * during an incident, its lead.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 30_000 });

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  CONSUMER_JOURNEY_REFUSAL,
  journeyActionMessage,
  journeyControlRefusal,
  journeyNoticeRecipients,
  journeySendBlock,
} from '@/data/enterprise/journeyLifecycle';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, CrisisIncident, Journey, Notification, SeedDB } from '@/data/types';
import JourneysChannels from '@/pages/JourneysChannels';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const db = getPackDB('cpg');
const people = routablePeople('cpg');
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const hearth = db.journeys.find((j) => j.id === 'JRN-001')!;
const campaignManager = byName('Campaign Manager, Meridian Marketing');
const headOfBrand = byName('Head of Brand, Meridian');
const corpComms = byName('Corporate Communications Lead');

const BLOCK = 'Blocked: CRI-002 is active on Hearth Tea; Autumn zero added sugar email (COM-006) is frozen.';

/** CRI-002 closed: the war room stands down, the freeze no longer blocks. */
/* Report R44: resolving does not release; the CMO lifts the freeze after legal clearance. */
const resolvedIncidents = (): CrisisIncident[] =>
  db.crisisIncidents.map((i) =>
    i.id === 'CRI-002'
      ? { ...i, status: 'Resolved', resolvedAt: DEMO_NOW_ISO, freezeLift: { byStakeholderId: 'STK-001', at: DEMO_NOW_ISO, reason: 'Claims Counsel cleared every send' } }
      : i,
  );
const closed: SeedDB = { ...db, crisisIncidents: resolvedIncidents() };

/** An employee journey: the same shape, sent to Meridian's employees. */
const employeeJourney: Journey = { ...hearth, id: 'JRN-900', name: 'Town hall follow-up', audienceId: 'AUD-008' };

describe('JRN-002: the rule', () => {
  it('lets only the Campaign Manager run a consumer journey', () => {
    expect(journeyControlRefusal(db, 'Campaign Manager', hearth)).toBeNull();
    expect(journeyControlRefusal(db, 'Internal Comms Manager', hearth)).toBe(CONSUMER_JOURNEY_REFUSAL);
    for (const role of ['PR Manager', 'Platform Admin', 'Brand Manager', 'CMO'] as AppRole[]) {
      expect(journeyControlRefusal(db, role, hearth), role).toMatch(/reads journeys only/);
    }
  });

  it('lets the Internal Communications Manager run an employee journey, and the PR Manager still none', () => {
    expect(journeyControlRefusal(db, 'Internal Comms Manager', employeeJourney)).toBeNull();
    expect(journeyControlRefusal(db, 'PR Manager', employeeJourney)).not.toBeNull();
  });

  it('blocks sending again while CRI-002 is active on Hearth Tea, naming the frozen send', () => {
    expect(journeySendBlock(db, hearth)).toBe(BLOCK);
    expect(journeySendBlock(closed, hearth)).toBeNull();
    // Silk Hair has no incident.
    expect(journeySendBlock(db, db.journeys.find((j) => j.id === 'JRN-002')!)).toBeNull();
  });

  it('tells the owner, the brand\'s Brand Manager and, during the incident, its lead', () => {
    expect(journeyNoticeRecipients(db, people, hearth)).toEqual([campaignManager.id, headOfBrand.id, corpComms.id]);
    expect(journeyNoticeRecipients(closed, people, hearth)).toEqual([campaignManager.id, headOfBrand.id]);
  });

  it('writes the line in the entry\'s words, dated by the demo clock', () => {
    expect(
      journeyActionMessage({ actorName: 'Pat', action: 'resumed', journey: hearth, at: '2026-10-31T23:59:59Z', reason: 'Claim cleared by counsel.' }),
    ).toBe('Pat resumed Hearth Tea club member nurture (JRN-001) on Oct 31, 2026: Claim cleared by counsel.');
  });
});

describe('JRN-002 on the page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const control = (name: string | RegExp) => screen.queryByRole('button', { name });
  const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);

  it.each(['PR Manager', 'Platform Admin', 'Internal Comms Manager'] as AppRole[])(
    'as %s, JRN-001 shows no Resume, Pause or Edit waits',
    (role) => {
      mountPage(JourneysChannels, '/journeys', role);
      expect(screen.getAllByText('Hearth Tea club member nurture').length).toBeGreaterThan(0);
      expect(control('Resume')).toBeNull();
      expect(control('Pause')).toBeNull();
      expect(control('Edit waits')).toBeNull();
      expect(control('Activate')).toBeNull();
    },
  );

  it('as Campaign Manager, Resume and Publish show the CRI-002 block', () => {
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    expect(control('Resume')).toBeDisabled();
    expect(screen.getByTestId('journey-send-block')).toHaveTextContent(BLOCK);
    fireEvent.click(control('Edit waits')!);
    expect(control('Publish v4')).toBeDisabled();
    expect(screen.getByTestId('journey-send-block')).toHaveTextContent(BLOCK);
    expect(storedRows<Journey>('journeys').some((j) => j.version === 4)).toBe(false);
  });

  it('after the incident closes, Resume asks for a reason and the Brand Manager\'s bell shows the line', () => {
    storeRows('crisisIncidents', resolvedIncidents());
    signIn(campaignManager.id);
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    expect(screen.queryByTestId('journey-send-block')).toBeNull();
    fireEvent.click(control('Resume')!);

    const dialog = within(screen.getByTestId('decision-confirm'));
    expect(dialog.getByText('Resume Hearth Tea club member nurture?')).toBeInTheDocument();
    expect(dialog.getByText('It sends to Household purchasers, India, UK and US.')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Resume' }));
    expect(dialog.getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<Journey>('journeys').find((j) => j.id === 'JRN-001')?.status ?? 'Paused').toBe('Paused');

    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: 'Claim wording cleared by counsel' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Resume' }));
    const resumed = storedRows<Journey>('journeys').find((j) => j.id === 'JRN-001');
    expect(resumed?.status).toBe('Active');
    expect(resumed?.updatedAt).toBe(DEMO_NOW_ISO);

    const line = `${campaignManager.name} resumed Hearth Tea club member nurture (JRN-001) on Oct 31, 2026: Claim wording cleared by counsel.`;
    const notices = storedRows<Notification>('notifications').filter((n) => n.subjectId === 'JRN-001');
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([campaignManager.id, headOfBrand.id].sort());
    expect(new Set(notices.map((n) => n.message))).toEqual(new Set([line]));
    cleanup();

    signIn(headOfBrand.id);
    mountPage(() => null, '/', 'Brand Manager', <NotificationPopover />);
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it('Pause asks for a reason before it stops a journey', () => {
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    fireEvent.click(screen.getAllByRole('button', { name: 'Load into workbench' })[0]);
    fireEvent.click(control('Pause')!);
    const dialog = within(screen.getByTestId('decision-confirm'));
    expect(dialog.getByText('Pause Silk Hair repair routine, India?')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Pause' }));
    expect(dialog.getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: 'Retailer asked us to hold sends' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Pause' }));
    expect(storedRows<Journey>('journeys').find((j) => j.id === 'JRN-002')?.status).toBe('Paused');
    expect(storedRows<Notification>('notifications').filter((n) => n.subjectId === 'JRN-002').length).toBeGreaterThan(0);
  });

  it('after the incident closes, Publish v4 confirms and dates the new version by the demo clock', () => {
    storeRows('crisisIncidents', resolvedIncidents());
    mountPage(JourneysChannels, '/journeys', 'Campaign Manager');
    fireEvent.click(control('Edit waits')!);
    fireEvent.click(control('Publish v4')!);
    const dialog = within(screen.getByTestId('decision-confirm'));
    expect(dialog.getByText('Publish v4 of Hearth Tea club member nurture?')).toBeInTheDocument();
    expect(dialog.getByText('New entrants will use it.')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Publish' }));
    const v4 = storedRows<Journey>('journeys').find((j) => j.name === hearth.name && j.version === 4);
    expect(v4?.createdAt).toBe(DEMO_NOW_ISO);
    const notices = storedRows<Notification>('notifications').filter((n) => n.subjectId === v4?.id);
    expect(notices[0]?.message).toMatch(/published v4 of Hearth Tea club member nurture \(JRN-004\) on Oct 31, 2026\.$/);
  });
});
