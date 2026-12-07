/**
 * ORCH-001 on Meridian (the cpg pack). Consumer brands' journeys on /orchestration are
 * created, edited, capped and deleted only by the Campaign Manager; the Internal
 * Communications Manager keeps those rights on employee journeys only. A deleted draft
 * tells its owner and its brand's Brand Manager.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 30_000 });

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  JOURNEY_DELETE_LAUNCHED_REFUSAL,
  JOURNEY_EMPLOYEE_ONLY_REFUSAL,
  ORCHESTRATION_COLLECTIONS,
  capEditRefusal,
  canCreateJourneys,
  canEditJourneys,
  getOrchestrationSeed,
  journeyDeleteRefusal,
  journeyDeletedNotices,
  journeyEditRefusal,
  type OrchestrationJourney,
} from '@/data/enterprise/orchestration';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification, SeedDB } from '@/data/types';
import OrchestrationPage from '@/pages/OrchestrationPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

const db = getPackDB('cpg');
const people = routablePeople('cpg');
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const seed = getOrchestrationSeed();
const refill = seed.journeys.find((j) => j.name === 'Refill pouch pre-launch, UK')!;
const hearth = seed.journeys.find((j) => j.name === 'Hearth Tea club member nurture')!;
const campaignManager = byName('Campaign Manager, Meridian Marketing');
const homeCare = byName('Brand Manager, Home Care');
const LINE = `${campaignManager.name} deleted the draft journey Refill pouch pre-launch, UK on Oct 31, 2026.`;

/** A pack journey sent to the people directory, and its copy in this module. */
const withEmployeeJourney: SeedDB = {
  ...db,
  journeys: [...db.journeys, { ...db.journeys[0], id: 'JRN-900', name: 'Town hall follow-up', audienceId: 'AUD-008' }],
};
const employeeCopy: OrchestrationJourney = { ...refill, id: 'JNY-900', name: 'Town hall follow-up', sourceJourneyId: 'JRN-900' };

describe('ORCH-001: the rule', () => {
  it('gives the Internal Communications Manager no edit, delete or cap on a consumer brand', () => {
    expect(journeyEditRefusal('Internal Comms Manager', refill, db)).toBe(JOURNEY_EMPLOYEE_ONLY_REFUSAL);
    expect(journeyDeleteRefusal('Internal Comms Manager', refill, db)).toBe(JOURNEY_EMPLOYEE_ONLY_REFUSAL);
    expect(capEditRefusal('Internal Comms Manager', hearth.brandId, seed.journeys, db)).toBe(JOURNEY_EMPLOYEE_ONLY_REFUSAL);
    expect(canCreateJourneys('Internal Comms Manager')).toBe(false);
  });

  it('keeps those rights for the Internal Communications Manager on an employee journey', () => {
    expect(journeyEditRefusal('Internal Comms Manager', employeeCopy, withEmployeeJourney)).toBeNull();
    expect(journeyDeleteRefusal('Internal Comms Manager', employeeCopy, withEmployeeJourney)).toBeNull();
    // The role column still shows the designer's right; it is per journey underneath.
    expect(canEditJourneys('Internal Comms Manager')).toBe(true);
  });

  it('lets the Campaign Manager edit, cap and delete a draft, but not delete a launched journey', () => {
    expect(journeyEditRefusal('Campaign Manager', refill, db)).toBeNull();
    expect(journeyDeleteRefusal('Campaign Manager', refill, db)).toBeNull();
    expect(capEditRefusal('Campaign Manager', hearth.brandId, seed.journeys, db)).toBeNull();
    expect(canCreateJourneys('Campaign Manager')).toBe(true);
    expect(journeyDeleteRefusal('Campaign Manager', hearth, db)).toBe(JOURNEY_DELETE_LAUNCHED_REFUSAL);
  });

  it('gives the Platform Admin and the PR Manager read only', () => {
    expect(journeyEditRefusal('Platform Admin', refill, db)).toMatch(/reads journeys only/);
    expect(journeyEditRefusal('PR Manager', refill, db)).toMatch(/reads journeys only/);
  });

  it('tells the owner and the brand\'s Brand Manager in the entry\'s words', () => {
    const notices = journeyDeletedNotices({ journey: refill, actorName: campaignManager.name, people, at: DEMO_NOW_ISO, seq: 1 });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([campaignManager.id, homeCare.id]);
    for (const n of notices) expect(n.message).toBe(LINE);
  });
});

describe('ORCH-001 on the page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);

  it('as Internal Communications Manager, the Sparkle Dish draft has no trash button and there is no New journey', () => {
    mountPage(OrchestrationPage, '/orchestration', 'Internal Comms Manager');
    expect(screen.getAllByText('Refill pouch pre-launch, UK').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Delete Refill pouch pre-launch, UK' })).toBeNull();
    expect(screen.queryByRole('button', { name: /New journey/ })).toBeNull();
  });

  it('as Internal Communications Manager, Caps and consent is read-only for a consumer brand', () => {
    mountPage(OrchestrationPage, `/orchestration?tab=gates&journey=${hearth.id}`, 'Internal Comms Manager');
    expect(screen.getByText(/Frequency cap for Hearth Tea/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save cap' })).toBeNull();
    expect(screen.getByLabelText('Per channel: messages')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /New version/ })).toBeNull();
  });

  it('as Campaign Manager, Delete works and the owner\'s and the Brand Manager\'s bells show the line', () => {
    signIn(campaignManager.id);
    mountPage(OrchestrationPage, '/orchestration', 'Campaign Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Refill pouch pre-launch, UK' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    const kept = storedRows<OrchestrationJourney>(ORCHESTRATION_COLLECTIONS.journeys);
    expect(kept.some((j) => j.id === refill.id)).toBe(false);
    const notices = storedRows<Notification>('notifications').filter((n) => n.subjectId === refill.id);
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([campaignManager.id, homeCare.id].sort());
    cleanup();

    for (const [person, role] of [[campaignManager, 'Campaign Manager'], [homeCare, 'Brand Manager']] as const) {
      signIn(person.id);
      mountPage(() => null, '/', role, <NotificationPopover />);
      fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
      expect(screen.getByText(LINE)).toBeInTheDocument();
      cleanup();
    }
  });
});
