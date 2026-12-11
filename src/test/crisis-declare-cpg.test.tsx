/**
 * GOV-001 on Meridian. Declaring an incident lists the sends it will pause and asks first,
 * assembles the war room the response needs (Claims Counsel and the brand's own Brand
 * Manager among them), notifies each member, and lets each member open the incident.
 * The Platform Admin has no "Declare incident".
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GovernanceRoute } from '@/components/governance/GovernanceRoute';
import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  DECLARE_BRAND_REFUSAL,
  DECLARE_ROLE_REFUSAL,
  DECLARE_SCOPE_REFUSAL,
  canOfferDeclare,
  declareRefusal,
  freezeSummary,
  marketPrFor,
  prMarketOf,
  sendsToFreeze,
  warRoomFor,
  warRoomNotices,
} from '@/data/enterprise/crisis';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Communication, CrisisIncident, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { canDo, canSeeNav } from '@/lib/rbac';
import { incidentTitleFor, restrictedRedactor } from '@/lib/restricted';
import GovernancePage from '@/pages/GovernancePage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const brandOf = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const regionOf = (code: string) => db.regions.find((r) => r.code === code)?.id as string;

const SPARKLE = brandOf('Sparkle Dish');
const IN = regionOf('IN');
const BR = regionOf('BR');
const US = regionOf('US');

const corpComms = byName('Corporate Communications Lead');
const cmo = byName('Chief Marketing Officer');
const counsel = byName('Claims Counsel');
const homeCare = byName('Brand Manager, Home Care');
const prUs = byName('PR Manager, United States');
const prBrazil = byName('PR Lead, Brazil');
const internal = byName('Internal Communications Manager');
const admin = byName('Marketing Technology Admin');
const contentLead = byName('Content Lead');
const campaignManager = byName('Campaign Manager, Meridian');

describe('GOV-001: the rules', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('seats the declarer, the Corporate Communications Lead as lead, the CMO, Claims Counsel, the brand\'s Brand Manager, the market\'s PR lead and Internal Communications', () => {
    const room = warRoomFor({ people, declarerId: cmo.id, brandId: SPARKLE, regionId: BR, regions: db.regions });
    expect(room.leadId).toBe(corpComms.id);
    // WF-006 adds the brand's Campaign Manager.
    expect(room.memberIds).toEqual([cmo.id, corpComms.id, counsel.id, homeCare.id, prBrazil.id, internal.id, campaignManager.id]);
    // The old roster's Content Lead is not a crisis seat.
    expect(room.memberIds).not.toContain(contentLead.id);
  });

  it('keeps the Corporate Communications Lead as lead whoever declares, and seats no one twice', () => {
    const room = warRoomFor({ people, declarerId: corpComms.id, brandId: SPARKLE, regionId: IN, regions: db.regions });
    expect(room.leadId).toBe(corpComms.id);
    expect(new Set(room.memberIds).size).toBe(room.memberIds.length);
    expect(room.memberIds).toEqual(expect.arrayContaining([corpComms.id, cmo.id, counsel.id, homeCare.id, internal.id]));
  });

  it('reads each PR person\'s market from their title, and seats the PR lead of the incident\'s market', () => {
    expect(prMarketOf(prUs, db.regions)).toBe(US);
    expect(prMarketOf(prBrazil, db.regions)).toBe(BR);
    expect(marketPrFor(people, SPARKLE, BR, db.regions)?.id).toBe(prBrazil.id);
    expect(marketPrFor(people, brandOf('Hearth Tea'), US, db.regions)?.id).toBe(prUs.id);
    // No PR lead of its own in India: the enterprise PR lead, who receives crisis alerts.
    expect(marketPrFor(people, SPARKLE, IN, db.regions)?.id).toBe(prBrazil.id);
  });

  it('lets the Corporate Communications Lead, the CMO, Claims Counsel and the market\'s PR lead declare, and not the Platform Admin', () => {
    const draft = { brandId: SPARKLE, regionId: BR };
    for (const p of [corpComms, cmo, counsel, prBrazil]) expect(declareRefusal(p, draft, people, db.regions), p.name).toBeNull();
    expect(declareRefusal(admin, draft, people, db.regions)).toBe(DECLARE_ROLE_REFUSAL);
    // Report R60: a declarer holds the brand first; the PR Manager, US does not hold Sparkle Dish.
    expect(declareRefusal(prUs, draft, people, db.regions)).toBe(DECLARE_BRAND_REFUSAL);
    expect(declareRefusal(prUs, { brandId: brandOf('Silk Hair'), regionId: BR }, people, db.regions)).toBe(`${prBrazil.name} leads PR for BR, so only they can declare an incident there.`);
    expect(declareRefusal(prUs, { brandId: brandOf('Hearth Tea'), regionId: US }, people, db.regions)).toBeNull();
    expect(declareRefusal(corpComms, { brandId: '', regionId: IN }, people, db.regions)).toBe(DECLARE_SCOPE_REFUSAL);
    expect(canOfferDeclare('Platform Admin')).toBe(false);
    expect(canDo('Platform Admin', 'governance', 'create')).toBe(false);
    expect(canDo('Legal/Compliance Reviewer', 'governance', 'create')).toBe(true);
  });

  it('lists the Sparkle Dish sends a freeze will pause, by id, subject and status', () => {
    const sends = sendsToFreeze(db, db.communications, db.channelExecutions, SPARKLE);
    expect(sends.map((c) => c.id)).toEqual(['COM-001', 'COM-023']);
    expect(freezeSummary(sends)).toBe(
      'COM-001 Multi-buy season: festive social (Live), COM-023 Festive stock-up social (Live) will be paused',
    );
    expect(sendsToFreeze(db, db.communications, db.channelExecutions, '')).toEqual([]);
  });

  it('writes one bell item per member in the entry\'s words', () => {
    const notices = warRoomNotices({
      incident: { id: 'CRI-009', title: 'Label misprint', warRoomStakeholderIds: [corpComms.id, homeCare.id] },
      brandName: 'Sparkle Dish',
      regionCode: 'IN',
      declarerName: corpComms.name,
      leadName: corpComms.name,
      at: '2026-11-30T23:59:59Z',
    });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([corpComms.id, homeCare.id]);
    expect(notices[0]).toMatchObject({
      notifKind: 'crisis',
      subjectEntity: 'CrisisIncident',
      subjectId: 'CRI-009',
      read: false,
      message: `You are on the war room for Label misprint (Sparkle Dish, IN), declared by ${corpComms.name}`,
    });
  });

  it('lets a war-room member read their own Restricted incident, and no one else outside the read roles', () => {
    const incident = { classification: 'Restricted' as const, title: 'Label misprint', warRoomStakeholderIds: [homeCare.id] };
    expect(incidentTitleFor(incident, 'Brand Manager', homeCare.id)).toBe('Label misprint');
    expect(incidentTitleFor(incident, 'Brand Manager', 'STK-006')).toBe('Restricted incident');
    expect(restrictedRedactor({ communications: [], crisisIncidents: [incident] }, 'Brand Manager', homeCare.id)('Label misprint')).toBe('Label misprint');
    expect(restrictedRedactor({ communications: [], crisisIncidents: [incident] }, 'Brand Manager')('Label misprint')).toBe('Restricted incident');
  });
});

describe('GOV-001: declaring on /governance', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
  const pick = (label: string, option: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  const declareSparkleDish = async () => {
    signIn(corpComms.id);
    mountPage(GovernancePage, '/governance', 'Corporate Comms Manager');
    fireEvent.click(screen.getByRole('button', { name: /Declare incident/ }));
    const dialog = screen.getByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: /Declare incident/ });
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'Label misprint' } });
    fireEvent.change(within(dialog).getByLabelText(/^Summary/), { target: { value: 'Wrong dosage printed on the refill pack.' } });
    // No brand or region is assumed: the declaration waits for both.
    expect(submit).toBeDisabled();
    pick('Brand', 'Sparkle Dish');
    expect(submit).toBeDisabled();
    pick('Region', 'IN');
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
  };

  /* Report R43: an India incident freezes the India send only; COM-023 is the UK festive social. */
  it('asks first, naming COM-001 (India only), and pauses nothing until confirmed', async () => {
    await declareSparkleDish();
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent('COM-001 Multi-buy season: festive social (Live) will be paused');
    expect(confirm).toHaveTextContent('Declare Label misprint and freeze 1 live send (COM-001)?');
    expect(confirm).not.toHaveTextContent('COM-023');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    // Back on the form, nothing written.
    expect(screen.getByRole('dialog')).toHaveTextContent('Declare incident');
    expect(storedRows<CrisisIncident>('crisisIncidents').some((i) => i.title === 'Label misprint')).toBe(false);
  });

  it('assembles the war room, pauses the India send and notifies every member', async () => {
    await declareSparkleDish();
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Declare' }));

    const roster = (await screen.findByText('War room roster')).closest('div.rounded-lg, [class*="card"]') ?? document.body;
    for (const p of [corpComms, cmo, counsel, homeCare, prBrazil, internal, campaignManager]) {
      expect(within(roster as HTMLElement).getByText(p.name)).toBeInTheDocument();
    }
    expect(within(roster as HTMLElement).queryByText(contentLead.name)).toBeNull();
    expect(within(roster as HTMLElement).getByText('7 members')).toBeInTheDocument();

    await waitFor(() => {
      const incident = storedRows<CrisisIncident>('crisisIncidents').find((i) => i.title === 'Label misprint');
      expect(incident).toMatchObject({
        id: 'CRI-003',
        leadStakeholderId: corpComms.id,
        affectedBrandIds: [SPARKLE],
        affectedRegionIds: [IN],
        declaredAt: DEMO_NOW_ISO,
      });
    });
    const comms = storedRows<Communication>('communications');
    expect(comms.filter((c) => c.status === 'Paused' && ['COM-001', 'COM-023'].includes(c.id)).map((c) => c.id)).toEqual(['COM-001']);

    // The war-room line only: WF-006 adds owner, Claims Counsel and watcher lines on the same incident.
    const notices = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-CRI-CRI-003-'));
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual(
      [corpComms.id, cmo.id, counsel.id, homeCare.id, prBrazil.id, internal.id, campaignManager.id].sort(),
    );
    for (const n of notices) {
      expect(n.message).toBe(`You are on the war room for Label misprint (Sparkle Dish, IN), declared by ${corpComms.name}`);
    }
  });

  it('lets each member outside the governance roles open the incident from the bell', async () => {
    await declareSparkleDish();
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Declare' }));
    await waitFor(() => expect(storedRows<CrisisIncident>('crisisIncidents').some((i) => i.id === 'CRI-003')).toBe(true));
    cleanup();

    /* GOV-004 (decision): the Brand Manager now reads governance to raise waivers; it still
       declares nothing. The Internal Comms Manager stays a war-room member only. */
    for (const [member, role] of [[homeCare, 'Brand Manager'], [internal, 'Internal Comms Manager']] as const) {
      const governanceReader = role === 'Brand Manager';
      expect(canSeeNav(role, 'governance'), role).toBe(governanceReader);
      signIn(member.id);
      mountPage(() => <GovernanceRoute><GovernancePage /></GovernanceRoute>, '/governance?incident=CRI-003', role, <NotificationPopover />);
      expect(screen.queryByText('This area is restricted')).toBeNull();
      expect(screen.getAllByText('Label misprint').length).toBeGreaterThan(0);
      expect(screen.getByText('War room roster')).toBeInTheDocument();
      // A war-room member only: their own incident, and none of the governance tabs.
      if (!governanceReader) expect(screen.queryByRole('tab', { name: 'Audit trail' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Declare incident/ })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
      const item = await screen.findByText(`You are on the war room for Label misprint (Sparkle Dish, IN), declared by ${corpComms.name}`);
      expect(item.closest('button')).not.toHaveAttribute('title');
      cleanup();
    }
  });

  it('gives the Marketing Technology Admin no "Declare incident"', () => {
    signIn(admin.id);
    mountPage(GovernancePage, '/governance', 'Platform Admin');
    expect(screen.getByRole('tab', { name: 'Crisis center' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Declare incident/ })).toBeNull();
  });

  it('shows "Declare incident" to Claims Counsel', () => {
    signIn(counsel.id);
    mountPage(GovernancePage, '/governance', 'Legal/Compliance Reviewer');
    expect(screen.getByRole('button', { name: /Declare incident/ })).toBeInTheDocument();
  });
});
