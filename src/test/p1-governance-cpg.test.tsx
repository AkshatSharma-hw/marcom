/**
 * P1/P2 wave, Governance & crisis on Meridian: GOV-004, GOV-005 and GOV-006.
 * GOV-002 and GOV-003 are proved by src/test/crisis-thread-cpg.test.tsx (WF-006).
 *
 *  - GOV-004: an overdue approval the reader can open links to it and offers "Nudge
 *    approver"; one they cannot is plain text naming who it waits on. A waiver is raised
 *    only by the campaign's owner, its Brand Manager or the CMO; the approver is told and
 *    the request is dated by the demo clock.
 *  - GOV-005: entries a sweep wrote read "System", not the signed-in person.
 *  - GOV-006: the incident title stops at 120 characters, and a long one clamps to two lines.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  WAIVER_OWNER_LINE, canRaiseWaiver, nudgeNotice, overduePlainLine, systemActorOf, waiverCampaignsFor,
} from '@/data/enterprise/governanceChase';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Approval, AppRole, CrisisIncident, Notification, Policy } from '@/data/types';
import GovernancePage from '@/pages/GovernancePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const cmo = named('Chief Marketing Officer');
const headOfBrand = named('Head of Brand');
const campaignManager = named('Campaign Manager, Meridian');
const prUs = named('PR Manager, United States');
const prLead = named('PR Lead, Brazil');
const admin = named('Marketing Technology Admin');
const homeCare = named('Brand Manager, Home Care');
const corpComms = named('Corporate Communications Lead');

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const openTab = (name: RegExp) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};
const openBell = () => fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
const campaign = (id: string) => db.campaigns.find((c) => c.id === id)!;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('GOV-004: who raises a waiver', () => {
  it('is the campaign owner, its brand\'s Brand Manager or the CMO; never the Platform Admin', () => {
    // CAMP-007: CMP-001 Sparkle Dish Multi-buy Season — India is owned by Brand Manager, Home Care;
    // CMP-003 (Hearth Tea) by the Campaign Manager.
    expect(campaign('CMP-001').ownerStakeholderId).toBe(homeCare.id);
    expect(canRaiseWaiver(homeCare, campaign('CMP-001'))).toBe(true);
    expect(canRaiseWaiver(cmo, campaign('CMP-001'))).toBe(true);
    expect(canRaiseWaiver(campaignManager, campaign('CMP-001'))).toBe(false);
    expect(canRaiseWaiver(prUs, campaign('CMP-001'))).toBe(false);
    expect(campaign('CMP-003').ownerStakeholderId).toBe(campaignManager.id);
    expect(canRaiseWaiver(campaignManager, campaign('CMP-003'))).toBe(true);
    expect(canRaiseWaiver(prUs, campaign('CMP-003'))).toBe(false);
    expect(canRaiseWaiver(admin, campaign('CMP-001'))).toBe(false);
    expect(canRaiseWaiver(named('Claims Counsel'), campaign('CMP-001'))).toBe(false);
    expect(waiverCampaignsFor(admin, db.campaigns)).toEqual([]);
  });

  it('as Marketing Technology Admin there is no "Request waiver", only the owner line', () => {
    signIn(admin.id);
    mountPage(GovernancePage, '/governance', 'Platform Admin');
    openTab(/Exceptions/);
    expect(screen.queryByRole('button', { name: /Request waiver/ })).toBeNull();
    expect(screen.getByText(WAIVER_OWNER_LINE)).toBeInTheDocument();
  });

  it('as CMO a waiver is dated Oct 31, 2026 and the Head of Brand\'s bell has the line', async () => {
    // Every Meridian policy is legal or regulatory, which marketing never waives (GR-07),
    // so a brand policy is added for the waiver path.
    const brandPolicy: Policy = {
      ...db.policies[0],
      id: 'POL-090',
      name: 'Brand tone on promotional copy',
      policyKind: 'brand',
    };
    // Policies are seed-only (no store collection), so the brand policy goes in the seed for this test.
    const seedPolicies = getSeedDB().policies;
    seedPolicies.unshift(brandPolicy);
    onTestFinished(() => {
      seedPolicies.splice(seedPolicies.indexOf(brandPolicy), 1);
    });
    signIn(cmo.id);
    mountPage(GovernancePage, '/governance', 'CMO');
    openTab(/Exceptions/);
    fireEvent.click(screen.getByRole('button', { name: /Request waiver/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/Justification/), { target: { value: 'Festive window closes before the tone review.' } });
    fireEvent.click(dialog.getByRole('button', { name: /Submit waiver request/ }));

    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-WVR-'))).toBe(true));
    const created = storedRows<Approval>('approvals').find((a) => a.workflowStageId === 'WFS-014' && a.createdAt === DEMO_NOW_ISO);
    expect(created).toBeDefined();
    expect(created?.slaDueAt).toBe('2026-11-01T23:59:59.000Z');
    const line = `Waiver requested on Sparkle Dish Multi-buy Season — India: Brand tone on promotional copy. Requested by ${cmo.name}, due Nov 1, 2026`;
    const notice = storedRows<Notification>('notifications').find((n) => n.message === line);
    expect(notice?.recipientStakeholderId).toBe(headOfBrand.id);
    expect(notice?.subjectId).toBe(created?.id);
    cleanup();

    signIn(headOfBrand.id);
    mountPage(() => null, '/', 'Brand Manager', <NotificationPopover />);
    openBell();
    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it('a legal policy goes to Claims Counsel as a legal review, and Counsel is told', async () => {
    signIn(cmo.id);
    mountPage(GovernancePage, '/governance', 'CMO');
    openTab(/Exceptions/);
    fireEvent.click(screen.getByRole('button', { name: /Request waiver/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/Justification/), { target: { value: 'Retailer asked for the claim on shelf talkers.' } });
    fireEvent.click(dialog.getByRole('button', { name: /Request legal review/ }));
    const counsel = named('Claims Counsel');
    await waitFor(() =>
      expect(storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-WVR-'))?.recipientStakeholderId).toBe(counsel.id),
    );
    expect(storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-WVR-'))?.message).toMatch(
      /^Legal review requested on Sparkle Dish Multi-buy Season — India: .+\. Requested by Chief Marketing Officer, Meridian, due Nov 2, 2026$/,
    );
  });
});

describe('GOV-004: overdue approvals', () => {
  it('as Corporate Communications Lead an overdue row opens its approval and "Nudge approver" reaches the approver\'s bell', async () => {
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance', 'Corporate Comms Manager');
    const nudges = screen.getAllByRole('button', { name: /^Nudge approver of / });
    expect(nudges.length).toBeGreaterThan(0);
    const row = nudges[0].parentElement as HTMLElement;
    const link = within(row).getByRole('link');
    expect(link.getAttribute('href')).toMatch(/^\/approvals\?focus=|^\/execution\?tab=approvals$/);
    const item = nudges[0].getAttribute('aria-label')!.replace('Nudge approver of ', '');
    fireEvent.click(nudges[0]);

    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-NUDGE-'))).toBe(true));
    const nudge = storedRows<Notification>('notifications').find((n) => n.id.startsWith('NTF-NUDGE-'))!;
    expect(nudge.message).toBe(`Reminder from ${corpComms.name}: ${item} is overdue`);
    expect(nudge.at).toBe(DEMO_NOW_ISO);
    cleanup();

    const approver = people.find((p) => p.id === nudge.recipientStakeholderId)!;
    signIn(approver.id);
    mountPage(() => null, '/', approver.role as AppRole, <NotificationPopover />);
    openBell();
    expect(await screen.findByText(nudge.message)).toBeInTheDocument();
  });

  it('a second nudge on the same approval is its own bell item', () => {
    const approval = { id: 'APR-002', source: 'Approvals' as const, approverStakeholderId: 'STK-006', escalatedToStakeholderId: '' };
    const first = nudgeNotice({ approval, item: 'X', fromName: 'A', existingIds: new Set() });
    const second = nudgeNotice({ approval, item: 'X', fromName: 'A', existingIds: new Set([first.id]) });
    expect(first.id).toBe('NTF-NUDGE-APR-002');
    expect(second.id).toBe('NTF-NUDGE-APR-002-2');
  });

  it('as PR Lead, Brazil the overdue rows are plain text naming the approver, with no link or nudge', () => {
    signIn(prLead.id);
    mountPage(GovernancePage, '/governance', prLead.role as AppRole);
    const plain = screen.getAllByTestId('overdue-plain');
    expect(plain.length).toBeGreaterThan(0);
    for (const row of plain) {
      expect(row.textContent).toMatch(/ waits on .+, \d+ days?/);
      expect(row.closest('a')).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /^Nudge approver/ })).toBeNull();
    expect(screen.queryAllByRole('link').some((a) => a.getAttribute('href')?.startsWith('/approvals'))).toBe(false);
    expect(overduePlainLine('Glow Pure serum launch page', 'Claims Counsel, Enterprise Legal', '2026-10-28T23:59:59Z')).toBe(
      'Glow Pure serum launch page waits on Claims Counsel, Enterprise Legal, 3 days',
    );
  });
});

describe('GOV-005: system events in the audit trail', () => {
  it('as any role, notices a sweep wrote read "System", while a person\'s own change names them', () => {
    expect(systemActorOf({ collection: 'notifications', recordId: 'NTF-GOV-ESC-APR-GOV-006-R1-S1' })).toBe('System (Approval governance agent)');
    expect(systemActorOf({ collection: 'notifications', recordId: 'NTF-AGT-EXIT-AGY-001' })).toBe('System (Agency management agent)');
    expect(systemActorOf({ collection: 'notifications', recordId: 'NTF-NUDGE-APR-002' })).toBeNull();

    const at = DEMO_NOW_ISO;
    const entry = (id: string, actor: string, action: string, entityType: string, entityId: string, detail: string) => ({
      id, actorStakeholderId: actor, action, entityType, entityId, at, detail, createdAt: at, updatedAt: at,
    });
    localStorage.setItem(
      `marcomm-store:${PACK}`,
      JSON.stringify({
        __v: 'v1',
        data: {},
        audit: [
          entry('AUD-R-1', prLead.id, 'notification.created', 'Notification', 'NTF-GOV-ESC-APR-GOV-006-R1-S1', 'Created notification NTF-GOV-ESC-APR-GOV-006-R1-S1.'),
          entry('AUD-R-2', prLead.id, 'notification.created', 'Notification', 'NTF-AGT-EXIT-AGY-001', 'Created notification NTF-AGT-EXIT-AGY-001.'),
          entry('AUD-R-3', corpComms.id, 'crisisIncident.updated', 'CrisisIncident', 'CRI-002', 'Updated crisis incident CRI-002.'),
        ],
      }),
    );
    for (const [person, role] of [[prLead, prLead.role], [cmo, 'CMO']] as const) {
      signIn(person.id);
      mountPage(GovernancePage, '/governance', role as AppRole);
      openTab(/Audit trail/);
      const rowOf = (id: string) => screen.getAllByText((_, el) => el?.tagName === 'TR' && (el.textContent ?? '').includes(id))[0];
      expect(within(rowOf('NTF-GOV-ESC-APR-GOV-006-R1-S1')).getByText('System (Approval governance agent)')).toBeInTheDocument();
      expect(within(rowOf('NTF-AGT-EXIT-AGY-001')).getByText('System (Agency management agent)')).toBeInTheDocument();
      expect(within(rowOf('Updated crisis incident CRI-002')).getByText(corpComms.name)).toBeInTheDocument();
      expect(within(rowOf('NTF-GOV-ESC-APR-GOV-006-R1-S1')).queryByText(person.name)).toBeNull();
      cleanup();
    }
  });
});

describe('GOV-006: incident title length', () => {
  it('refuses a 121st character and counts toward 120', () => {
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: /Declare incident/ }));
    const input = screen.getByLabelText(/^Title/) as HTMLInputElement;
    expect(input.maxLength).toBe(120);
    fireEvent.change(input, { target: { value: 'a'.repeat(118) } });
    expect(screen.getByText('118 / 120')).toBeInTheDocument();
    expect(screen.queryByText('Keep the title under 120 characters')).toBeNull();
    fireEvent.change(input, { target: { value: 'a'.repeat(121) } });
    expect(input.value).toHaveLength(120);
    expect(screen.getByText('120 / 120')).toBeInTheDocument();
    expect(screen.getByText('Keep the title under 120 characters')).toBeInTheDocument();
  });

  it('a stored long title clamps to two lines in the detail header, the whole title on hover', () => {
    const long = `Hearth Tea ${'label claim complaints from club shoppers '.repeat(15)}`.trim();
    const incidents = db.crisisIncidents.map((i): CrisisIncident => (i.id === 'CRI-002' ? { ...i, title: long } : i));
    storeRows('crisisIncidents', incidents);
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance?incident=CRI-002', 'Corporate Comms Manager');
    const header = screen.getByTestId('incident-detail-title');
    expect(header).toHaveClass('line-clamp-2');
    expect(header).toHaveAttribute('title', long);
  });
});
