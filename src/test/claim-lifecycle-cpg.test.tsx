/**
 * WF-003 on Meridian, end to end: request → signatures → library → withdrawal.
 *
 * The entry's Check, step by step across the pages, as the named people:
 *   1. the Head of Brand proposes a Product benefits claim on /guardrails, and the Creative
 *      Lead is told it waits on their signature;
 *   2. the Creative Lead signs on /guardrails, and the VP of Brand's Approvals lists it and
 *      the VP's bell shows the chain table's line;
 *   3. Claims Counsel has no Approve on a Safety claim the VP has not signed ("Waiting on VP
 *      of Brand"); once the VP signs on Approvals, Counsel is told and signs last, the claim
 *      enters the library and the requester and the brand's Campaign Manager are told;
 *   4. Claims Counsel withdraws CLM-003 with a reason: BRF-001, BRF-007 and BRF-008 read
 *      "Claim withdrawn, choose another" and their owner is told in the chain table's words.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { BRIEF_COLLECTIONS, type CreativeBrief } from '@/data/enterprise/creative';
import {
  claimDecisionBlock, getClaimRequestSeed, requestFromDraft, type ClaimRequest,
} from '@/data/enterprise/guardrailRequests';
import { GUARDRAILS_COLLECTIONS, claimsForBrand, type ClaimRecord } from '@/data/enterprise/guardrails';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CreativePage from '@/pages/CreativePage';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => {
  const found = people.find((p) => p.id === id);
  if (!found) throw new Error(`No ${id} in ${PACK}`);
  return found;
};
const headOfBrand = person('STK-006');
const creativeLead = person('STK-O17');
const vpOfBrand = person('STK-O02');
const counsel = person('STK-003');
const campaignManager = person('STK-007');
const sparkleDish = 'BRD-001';
const silkHair = 'BRD-005';
const india = db.regions.find((r) => r.id === 'REG-IN')?.name as string;
const unitedKingdom = db.regions.find((r) => r.id === 'REG-GB')?.name as string;

const WORDING = 'Sparkle Dish lifts baked-on grease after a 10-minute soak';
const REASON = 'The cold-water soak test was run on the old formula only.';

/* A Safety claim the Head of Brand raised earlier, for Counsel's out-of-turn check. */
const safetyAsk: ClaimRequest = {
  ...requestFromDraft({
    kind: 'New claim', wording: 'Silk Hair is safe for colour-treated hair', brandId: silkHair, category: 'Safety',
    proofLink: '/research?insight=INS-005', markets: ['REG-IN'], personaIds: [], expiresOn: '2027-09-17',
  }, headOfBrand.id),
  id: 'CRQ-006',
};

const as = (personId: string, role: AppRole, Page: Parameters<typeof mountPage>[0], path: string, extra?: Parameters<typeof mountPage>[3]) => {
  cleanup();
  localStorage.setItem('marcomm-user', personId);
  return mountPage(Page, path, role, extra);
};
const bellOf = async (personId: string, role: AppRole, line: string) => {
  as(personId, role, () => null, '/', <NotificationPopover />);
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  return screen.findByText(line);
};
const request = (id: string) => storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests).find((r) => r.id === id);
const noticesTo = (personId: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === personId);
const requestRow = (id: string) =>
  screen.getAllByTestId('guardrails-requests-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const queueRow = (id: string) => screen.queryAllByTestId('claim-queue-row').find((r) => r.getAttribute('data-row-id') === id);
const pick = (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const confirm = (verb: string, note?: string) => {
  const dialog = screen.getByTestId('decision-confirm');
  if (note) fireEvent.change(within(dialog).getByLabelText(/Reason|Note/), { target: { value: note } });
  fireEvent.click(within(dialog).getByRole('button', { name: verb }));
};

describe('WF-003: a claim from request to withdrawal on Meridian', () => {
  beforeAll(() => {
    localStorage.clear();
    installPageStubs();
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, getClaimRequestSeed(PACK));
  });

  afterEach(() => {
    cleanup();
  });

  it('runs on Meridian with the people the chain names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(headOfBrand).toMatchObject({ name: 'Head of Brand, Meridian', role: 'Brand Manager' });
    expect(creativeLead.brandIds).toEqual(expect.arrayContaining([sparkleDish, silkHair]));
    expect(vpOfBrand.role).toBe('VP of Brand');
    expect(counsel).toMatchObject({ role: 'Legal/Compliance Reviewer', name: expect.stringMatching(/^Claims Counsel/) });
  });

  it('1. as Head of Brand, proposing a Product benefits claim tells the Creative Lead', async () => {
    as(headOfBrand.id, 'Brand Manager', GuardrailsPage, '/guardrails?tab=claims');
    fireEvent.click(screen.getAllByRole('button', { name: 'Propose claim' })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Claim wording'), { target: { value: WORDING } });
    pick('Category', 'Product benefits');
    fireEvent.change(within(dialog).getByLabelText('Expires on'), { target: { value: '2027-09-17' } });
    fireEvent.change(within(dialog).getByLabelText('Proof link'), { target: { value: '/research?insight=INS-002' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: india }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: unitedKingdom }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to legal' }));

    expect(request('CRQ-005')).toMatchObject({ wording: WORDING, brandId: sparkleDish, status: 'In review', requestedByStakeholderId: headOfBrand.id });
    const line = 'CRQ-005 (Sparkle Dish, Product benefits) from Head of Brand, Meridian is waiting on your signature.';
    expect(noticesTo(creativeLead.id).map((n) => n.message)).toContain(line);
    expect(noticesTo(vpOfBrand.id).some((n) => n.subjectId === 'CRQ-005')).toBe(false);
    expect(await bellOf(creativeLead.id, 'Creative Lead', line)).toBeInTheDocument();
  });

  it('2. after the Creative Lead signs, the VP of Brand\'s Approvals lists it and the VP\'s bell shows the line', async () => {
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, [...storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests), safetyAsk]);
    as(vpOfBrand.id, 'VP of Brand', ApprovalsInbox, '/approvals');
    expect(queueRow('CRQ-005')).toBeUndefined();

    as(creativeLead.id, 'Creative Lead', GuardrailsPage, '/guardrails?tab=claims');
    expect(within(requestRow('CRQ-005')).getByTestId('claim-route')).toHaveTextContent('Waiting on you');
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-006' }));
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(request('CRQ-005')).toMatchObject({ status: 'In review', signOffs: [{ role: 'Creative Lead', stakeholderId: creativeLead.id }] });
    expect(within(requestRow('CRQ-005')).getByTestId('claim-route')).toHaveTextContent('Signed by Creative Lead, waiting on VP of Brand');

    as(vpOfBrand.id, 'VP of Brand', ApprovalsInbox, '/approvals');
    expect(queueRow('CRQ-005')).toHaveTextContent(`Claim · CRQ-005 · ${WORDING} · waiting on your signature`);
    expect(queueRow('CRQ-005')).toHaveTextContent('Signed by Creative Lead, waiting on you');
    const line = 'CRQ-005 (Sparkle Dish, Product benefits) is signed by the Creative Lead and waits on your signature.';
    expect(await bellOf(vpOfBrand.id, 'VP of Brand', line)).toBeInTheDocument();
  });

  it('3. Claims Counsel has no Approve on a Safety claim before the VP signs, and signs last once the VP has', async () => {
    as(counsel.id, 'Legal/Compliance Reviewer', GuardrailsPage, '/guardrails?tab=claims');
    expect(request('CRQ-006')).toMatchObject({ category: 'Safety', signOffs: [{ role: 'Creative Lead' }] });
    expect(screen.queryByRole('button', { name: 'Approve CRQ-006' })).toBeNull();
    expect(within(requestRow('CRQ-006')).getByTestId('claim-route')).toHaveTextContent('Signed by Creative Lead, waiting on VP of Brand');
    expect(claimDecisionBlock(request('CRQ-006') as ClaimRequest, counsel)).toBe('Waiting on VP of Brand.');
    expect(screen.queryByRole('button', { name: 'Approve CRQ-005' })).toBeNull();

    as(vpOfBrand.id, 'VP of Brand', ApprovalsInbox, '/approvals');
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    expect(screen.getByTestId('decision-confirm')).toHaveTextContent('CRQ-005 goes on to Claims Counsel, who is told.');
    confirm('Approve', 'Evidence read: proof and markets checked.');
    expect(request('CRQ-005')).toMatchObject({ status: 'In review', signOffs: [{ role: 'Creative Lead' }, { role: 'VP of Brand', stakeholderId: vpOfBrand.id }] });
    expect(queueRow('CRQ-005')).toBeUndefined();
    const toCounsel = 'CRQ-005 is signed by the Creative Lead and the VP of Brand and waits on your legal signature.';
    expect(noticesTo(counsel.id).map((n) => n.message)).toContain(toCounsel);
    expect(storedRows<ClaimRecord>(BRAND_COLLECTIONS.claims).some((c) => c.wording === WORDING)).toBe(false);

    as(counsel.id, 'Legal/Compliance Reviewer', ApprovalsInbox, '/approvals');
    expect(queueRow('CRQ-005')).toHaveTextContent('Signed by Creative Lead and VP of Brand, waiting on you');
    expect(queueRow('CRQ-006')).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    confirm('Approve', 'Evidence read: proof and markets checked.');

    const decided = request('CRQ-005') as ClaimRequest;
    expect(decided).toMatchObject({ status: 'Approved', claimId: 'CLM-010' });
    const library = storedRows<ClaimRecord>(BRAND_COLLECTIONS.claims);
    expect(claimsForBrand(library, sparkleDish).find((c) => c.id === 'CLM-010')).toMatchObject({ wording: WORDING, markets: ['REG-IN', 'REG-GB'] });
    const approved = 'Your claim request CRQ-005 was approved as CLM-010, valid in IN, GB until Sep 17, 2027.';
    expect(noticesTo(headOfBrand.id).map((n) => n.message)).toContain(approved);
    expect(noticesTo(campaignManager.id).map((n) => n.message))
      .toContain('Claim request CRQ-005 (Sparkle Dish, Product benefits) was approved as CLM-010, valid in IN, GB until Sep 17, 2027.');
    expect(await bellOf(headOfBrand.id, 'Brand Manager', approved)).toBeInTheDocument();
  });

  it('4. withdrawing CLM-003 with a reason reopens BRF-001, BRF-007 and BRF-008 and tells their owner', async () => {
    as(counsel.id, 'Legal/Compliance Reviewer', GuardrailsPage, '/guardrails?tab=claims');
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw CLM-003' }));
    expect(within(screen.getByTestId('withdraw-impact')).getByText(/^BRF-001 /)).toBeInTheDocument();
    confirm('Withdraw', REASON);
    expect(storedRows<ClaimRecord>(BRAND_COLLECTIONS.claims).find((c) => c.id === 'CLM-003')).toMatchObject({ status: 'Withdrawn' });

    as(counsel.id, 'Legal/Compliance Reviewer', CreativePage, '/creative?tab=claims');
    const briefRow = (id: string) => screen.getAllByTestId('creative-claims-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
    for (const id of ['BRF-001', 'BRF-007', 'BRF-008']) {
      expect(within(briefRow(id)).getByText('Claim withdrawn, choose another')).toBeInTheDocument();
      expect(within(briefRow(id)).queryByRole('button', { name: `Clear claims on ${id}` })).toBeNull();
    }
    const owners = new Set(storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs)
      .filter((b) => ['BRF-001', 'BRF-007', 'BRF-008'].includes(b.id)).map((b) => b.ownerStakeholderId));
    expect([...owners]).toEqual([campaignManager.id]);
    const line = 'CLM-003 was withdrawn: The cold-water soak test was run on the old formula only. BRF-001, BRF-007, BRF-008 need a new mandatory claim.';
    expect(noticesTo(campaignManager.id).map((n) => n.message)).toContain(line);
    expect(await bellOf(campaignManager.id, 'Campaign Manager', line)).toBeInTheDocument();
  });
});

describe('WF-003: seeded requests and the market seed stay as they were', () => {
  it('keeps Meridian\'s four seeded requests unsigned and the library free of CLM-010', () => {
    expect(getClaimRequestSeed(PACK).map((r) => r.id)).toEqual(['CRQ-001', 'CRQ-002', 'CRQ-003', 'CRQ-004']);
    expect(getClaimRequestSeed(PACK).every((r) => !r.signOffs?.length)).toBe(true);
    expect(getBrandMarketSeed(PACK).claims.some((c) => c.id === 'CLM-010')).toBe(false);
  });
});
