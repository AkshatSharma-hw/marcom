/**
 * CUST-001 on Meridian. Consumer care acts on a consumer profile: "Record opt-out" per
 * channel, "Add note", "Open case" and "Correct contact details", gated on the customers
 * edit right the organizational structure gives, which only the Customer Relationship
 * Specialist holds. The Support chat event opens its summary.
 */

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { heldScope, isRestricted, seedGrants } from '@/data/enterprise/access';
import { orgPersonIdOf } from '@/data/enterprise/accessUsers';
import { individualInScope, type AccessView } from '@/data/enterprise/accessView';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  CARE_ROLE_REFUSAL, CONSUMER_CARE_ROLES, OPT_OUT_SOURCE, SUPPORT_CHAT_LABEL, canActForConsumerCare, careTargetOf, hasOptedOut,
  planCareCase, planCareNote, planContactCorrection, planOptOut, supportChatSummary, type CareCase,
} from '@/data/enterprise/customerCare';
import { CONSENT_CHANNELS, DATA_COLLECTIONS, getCustomerDataSeed, type ConsentRecord } from '@/data/enterprise/customerData';
import { CUSTOMER_COLLECTIONS, consentGrid, eventTimeline } from '@/data/enterprise/customers';
import { getEnterpriseDB } from '@/data/enterprise';
import type { AppRole } from '@/data/types';
import { personalFieldsOf } from '@/lib/auditTrail';
import { activeDemoPackId } from '@/lib/demoPack';
import CustomersPage from '@/pages/CustomersPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const CARE: AppRole = 'Customer Relationship Specialist';
const careId = orgPersonIdOf(CARE);
const held = heldScope(careId, seedGrants(PACK), PACK);
const view: AccessView = { ...held, role: CARE, userId: careId, restricted: isRestricted(held) };
const seed = getCustomerDataSeed(PACK);
const products = getEnterpriseDB(PACK).products;
const claims = getBrandMarketSeed(PACK).claims;

/* A consumer the specialist reaches, with a Support chat in the window when one has it. */
const reached = seed.individuals.filter(
  (p) =>
    individualInScope(p, seed.relationships, view) &&
    seed.relationships.some((r) => r.individualId === p.id && r.kind !== 'account-contact' && view.brandIds?.includes(r.brandId)),
);
const rowsOf = (id: string) => seed.relationships.filter((r) => r.individualId === id && view.brandIds?.includes(r.brandId));
const chatOf = (id: string) => eventTimeline(rowsOf(id), PACK).find((e) => e.label === SUPPORT_CHAT_LABEL);
const person = reached.find((p) => chatOf(p.id)) ?? reached[0];
const rows = rowsOf(person.id);
const target = careTargetOf(person, rows);
const brandId = rows[0].brandId;
/* A channel the seed has not already withdrawn, so the opt-out is new. */
const channel = CONSENT_CHANNELS.find((c) => !hasOptedOut(person, brandId, c, seed.consent)) ?? 'email';
const CHANNEL_HEADER = { email: 'Email', SMS: 'SMS', ads: 'Ads' }[channel];

describe('CUST-001: the rules', () => {
  it('runs on Meridian, on a consumer the specialist reaches', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(person).toBeDefined();
    expect(target.brandIds.length).toBeGreaterThan(0);
  });

  it('gives the actions to the role holding the customers edit right, and no one else', () => {
    expect([...CONSUMER_CARE_ROLES]).toEqual([CARE]);
    for (const role of ['Campaign Manager', 'Platform Admin', 'Brand Manager', 'CMO', 'Legal/Compliance Reviewer'] as AppRole[]) {
      expect(canActForConsumerCare(role), role).toBe(false);
      expect(planOptOut(role, target, brandId, 'email', seed.consent, seed.notices)).toEqual({ ok: false, refusal: CARE_ROLE_REFUSAL });
      expect(planCareNote(role, target, 'Called about a leak', 'STK-X').ok).toBe(false);
    }
  });

  it('files an opt-out the consent column reads as a withdrawal, once', () => {
    const plan = planOptOut(CARE, target, brandId, channel, seed.consent, seed.notices);
    expect(plan.ok).toBe(true);
    expect(plan.value).toMatchObject({
      individualId: person.id, brandId, channel, market: person.regionId, status: 'Withdrawn', source: OPT_OUT_SOURCE,
    });
    const consent: ConsentRecord[] = [{ ...(plan.value as Omit<ConsentRecord, 'id'>), id: 'CNS-NEW' }, ...seed.consent];
    const cell = consentGrid(person, [brandId], consent, seed.notices, seed.relationships).find((c) => c.channel === channel);
    expect(cell).toMatchObject({ allowed: false, reason: `Withdrawn for ${channel}.` });
    expect(planOptOut(CARE, target, brandId, channel, consent, seed.notices).refusal).toBe(`Already opted out of ${channel} for this brand.`);
  });

  it('refuses a brand outside the profile\'s relationships in scope', () => {
    const other = getEnterpriseDB(PACK).products.find((p) => !target.brandIds.includes(p.brandId))?.brandId as string;
    expect(planOptOut(CARE, target, other, 'SMS', seed.consent, seed.notices).ok).toBe(false);
    const draft = { type: 'Complaint' as const, brandId: other, productId: '', claimId: '', description: 'Leaking cap' };
    expect(planCareCase(CARE, target, draft, products, claims, careId).ok).toBe(false);
    expect(planCareNote(CARE, { ...target, brandIds: [] }, 'Hello', careId).ok).toBe(false);
  });

  it('opens a case only with a product and claim of its own brand', () => {
    const product = products.find((p) => p.brandId === brandId);
    const draft = { type: 'Query' as const, brandId, productId: product?.id ?? '', claimId: '', description: ' Asked about refills ' };
    const plan = planCareCase(CARE, target, draft, products, claims, careId);
    expect(plan.value).toMatchObject({ type: 'Query', brandId, status: 'Open', description: 'Asked about refills', regionId: person.regionId });
    const foreign = products.find((p) => p.brandId !== brandId) as (typeof products)[number];
    expect(planCareCase(CARE, target, { ...draft, productId: foreign.id }, products, claims, careId).refusal).toBe('Choose a product of this brand.');
    expect(planCareCase(CARE, target, { ...draft, description: '' }, products, claims, careId).ok).toBe(false);
  });

  it('corrects contact details only for a role that reads them, with valid values', () => {
    const draft = { email: 'corrected@example.com', phone: '+1 555 0199' };
    expect(planContactCorrection(CARE, target, person, draft).value).toEqual(draft);
    expect(planContactCorrection(CARE, target, person, { ...draft, email: 'not-an-email' }).ok).toBe(false);
    expect(planContactCorrection(CARE, target, person, { email: person.email, phone: person.phone }).refusal).toBe('Nothing changed.');
    expect(planContactCorrection('Brand Manager', target, person, draft).ok).toBe(false);
  });

  it('keeps note and case text out of the audit trail', () => {
    expect(personalFieldsOf(CUSTOMER_COLLECTIONS.notes)).toContain('text');
    expect(personalFieldsOf(CUSTOMER_COLLECTIONS.cases)).toContain('description');
  });

  it('gives a support chat a summary, and no other event one', () => {
    const chat = chatOf(person.id);
    expect(chat).toBeDefined();
    const summary = supportChatSummary(chat as NonNullable<typeof chat>, rows[0], PACK);
    expect(summary?.summary).toBeTruthy();
    expect(summary?.summary).not.toContain('@');
    expect(supportChatSummary({ id: 'EVT-X', label: 'Store visit' }, rows[0], PACK)).toBeNull();
  });
});

describe('CUST-001 on the Meridian profile page', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('marcomm-user', careId);
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const Profile = () => (
    <Routes>
      <Route path="/customers/:id" element={<CustomersPage />} />
    </Routes>
  );
  const open = async (role: AppRole) => {
    mountPage(Profile, `/customers/${person.id}`, role);
    return screen.findByTestId('profile-detail', {}, { timeout: 20_000 });
  };

  it('stores an opt-out the consent column shows', async () => {
    await open(CARE);
    const row = screen.getAllByTestId('consent-row')[0];
    const brand = within(row).getAllByRole('cell')[0].textContent as string;
    fireEvent.click(screen.getByRole('button', { name: `Record opt-out, ${brand}, ${CHANNEL_HEADER}` }));
    const stored = storedRows<ConsentRecord>(DATA_COLLECTIONS.consent).find(
      (r) => r.individualId === person.id && r.source === OPT_OUT_SOURCE,
    );
    expect(stored).toMatchObject({ brandId, channel, status: 'Withdrawn' });
    const cell = () => within(screen.getAllByTestId('consent-row')[0]).getAllByRole('cell')[1 + CONSENT_CHANNELS.indexOf(channel)];
    await waitFor(() => expect(cell().textContent).toContain('Not allowed'));
    expect(cell().textContent).toContain(`Withdrawn for ${channel}.`);
    expect(cell().textContent).toContain('Opt-out recorded');
  });

  it('creates a case listed on the profile', async () => {
    await open(CARE);
    const panel = screen.getByTestId('care-panel');
    expect(within(panel).getByText('No cases.')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Open case' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What the consumer raised'), { target: { value: 'Pack arrived leaking.' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Open case' }));
    });
    const cases = storedRows<CareCase>(CUSTOMER_COLLECTIONS.cases);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ individualId: person.id, type: 'Complaint', brandId, status: 'Open' });
    const listed = await within(screen.getByTestId('care-panel')).findByTestId('care-case');
    expect(listed.textContent).toContain('Complaint');
    expect(listed.textContent).toContain('Pack arrived leaking.');
  });

  it('adds a note and corrects contact details', async () => {
    await open(CARE);
    fireEvent.click(within(screen.getByTestId('care-panel')).getByRole('button', { name: 'Add note' }));
    const noteDialog = await screen.findByRole('dialog');
    fireEvent.change(within(noteDialog).getByLabelText('Note'), { target: { value: 'Prefers a call back.' } });
    fireEvent.click(within(noteDialog).getByRole('button', { name: 'Add note' }));
    expect(await within(screen.getByTestId('care-panel')).findByText('Prefers a call back.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Correct contact details' }));
    const contact = await screen.findByRole('dialog');
    fireEvent.change(within(contact).getByLabelText('Email'), { target: { value: 'fixed@example.com' } });
    fireEvent.click(within(contact).getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(screen.getByTestId('profile-detail').textContent).toContain('fixed@example.com'));
  });

  it('opens the Support chat summary', async () => {
    await open(CARE);
    const chat = within(screen.getByTestId('event-timeline')).getAllByRole('button', { name: SUPPORT_CHAT_LABEL })[0];
    expect(chat).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(chat);
    expect(chat).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-summary').textContent).toMatch(/Seeded summary/);
  });

  it('offers a Campaign Manager none of the consumer care actions', async () => {
    localStorage.removeItem('marcomm-user');
    await open('Campaign Manager');
    expect(screen.queryByRole('button', { name: /Record opt-out/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open case' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Correct contact details' })).toBeNull();
  });
});
