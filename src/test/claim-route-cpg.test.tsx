/**
 * GRD-001 on Meridian. One route for every claim: a Creative Lead and then the VP of Brand
 * sign, and Claims Counsel approves last (WF-003). Nobody approves alone, and a claim reaches
 * the library, and so the DAM upload form, only once all three have.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  CLAIM_ROUTE, claimDecisionBlock, claimRouteStatus, decideClaimRequest, getClaimRequestSeed, requestFromDraft,
  type ClaimRequest,
} from '@/data/enterprise/guardrailRequests';
import { GUARDRAILS_COLLECTIONS, claimsForBrand, type ClaimRecord } from '@/data/enterprise/guardrails';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const personOf = (role: string, brandId?: string) => {
  const found = people.find((p) => p.role === role && (!brandId || p.brandIds.includes(brandId)));
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const counsel = personOf('Legal/Compliance Reviewer');
const headOfBrand = people.find((p) => p.id === 'STK-006') ?? personOf('Brand Manager');
const seed = getClaimRequestSeed(PACK);
const safety = seed.find((r) => r.category === 'Safety') as ClaimRequest;
/* A brand both signers hold, so neither is refused for scope. */
const brandId = getPackDB(PACK).brands.map((b) => b.id).find((id) =>
  people.some((p) => p.role === 'Creative Lead' && p.brandIds.includes(id)) && people.some((p) => p.role === 'VP of Brand' && p.brandIds.includes(id)),
) as string;
const creative = personOf('Creative Lead', brandId);
const vp = personOf('VP of Brand', brandId);

const proposed = (): ClaimRequest => ({
  ...requestFromDraft({
    kind: 'New claim', wording: 'Leaves hair visibly smoother after one wash.', brandId, category: 'Product benefits',
    proofLink: getBrandMarketSeed(PACK).claims[0].proofLink, markets: [getPackDB(PACK).regions[0].id], personaIds: [], expiresOn: '2027-11-30',
  }, headOfBrand.id),
  id: 'CRQ-005',
});

describe('GRD-001: the claim route on Meridian', () => {
  it('names the Claims Counsel as Meridian\'s legal reviewer', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(counsel).toMatchObject({ id: 'STK-003', name: expect.stringMatching(/^Claims Counsel/) });
    expect(CLAIM_ROUTE).toEqual(['Creative Lead', 'VP of Brand', 'Legal/Compliance Reviewer']);
  });

  /* WF-003: this used to record Counsel's Approve on a fresh request as the first signature.
     Counsel now signs last, so a fresh request waits on the Creative Lead. */
  it('gives Claims Counsel no signature on a fresh Safety request: it waits on the Creative Lead', () => {
    expect(safety.status).toBe('In review');
    expect(decideClaimRequest(safety, 'Approved', counsel)).toEqual({ ok: false, error: 'Waiting on Creative Lead.' });
    expect(claimRouteStatus(safety)).toBe('Waiting on Creative Lead');
    expect(claimDecisionBlock(safety, counsel)).toBe('Waiting on Creative Lead.');
  });

  it('holds the Head of Brand\'s Product benefits claim for Claims Counsel after both signers', () => {
    let request = proposed();
    expect(claimRouteStatus(request)).toBe('Waiting on Creative Lead');
    expect(claimDecisionBlock(request, headOfBrand)).toContain('This needs the Creative Lead, the VP of Brand and Claims Counsel');
    for (const signer of [creative, vp]) {
      const outcome = decideClaimRequest(request, 'Approved', signer);
      if (outcome.ok === false) throw new Error(outcome.error);
      expect(outcome.complete).toBe(false);
      request = { ...request, ...outcome.patch };
    }
    expect(request.status).toBe('In review');
    expect(claimRouteStatus(request)).toBe('Signed by Creative Lead and VP of Brand, waiting on Claims Counsel');
    expect(decideClaimRequest(request, 'Approved', counsel)).toMatchObject({ ok: true, complete: true, patch: { status: 'Approved' } });
  });

  it('lets no one decide a request they raised, Claims Counsel included', () => {
    const own = { ...proposed(), requestedByStakeholderId: counsel.id };
    expect(claimDecisionBlock(own, counsel)).toBe(OWN_DECISION_REFUSAL);
    expect(decideClaimRequest(own, 'Approved', counsel)).toMatchObject({ ok: false, error: OWN_DECISION_REFUSAL });
  });
});

describe('GRD-001 on the Meridian guardrails page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const claims = () => mountPage(GuardrailsPage, '/guardrails?tab=claims', 'Legal/Compliance Reviewer');
  const as = (role: Parameters<typeof mountPage>[2]) => {
    cleanup();
    mountPage(GuardrailsPage, '/guardrails?tab=claims', role);
  };
  const rowOf = (id: string) =>
    screen.getAllByTestId('guardrails-requests-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const request = (id: string) => storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests).find((r) => r.id === id);
  const library = () => storedRows<ClaimRecord>(BRAND_COLLECTIONS.claims);
  const offered = (wording: string) => claimsForBrand(library(), brandId).some((c) => c.wording === wording);

  /* WF-003: Counsel's Approve on a fresh request used to record a signature. Counsel signs last now. */
  it('offers Claims Counsel only Reject on a fresh Safety request, which waits on the Creative Lead', () => {
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, seed);
    claims();
    expect(screen.queryByRole('button', { name: `Approve ${safety.id}` })).toBeNull();
    expect(screen.getByRole('button', { name: `Reject ${safety.id}` })).toBeInTheDocument();
    expect(within(rowOf(safety.id)).getByTestId('claim-route')).toHaveTextContent('Waiting on Creative Lead');
  });

  it('keeps a proposed claim out of the library and the upload form until Claims Counsel approves', () => {
    const asked = proposed();
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, [...seed, asked]);
    storeRows(BRAND_COLLECTIONS.claims, getBrandMarketSeed(PACK).claims);

    as('Creative Lead');
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    as('VP of Brand');
    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));

    expect(request('CRQ-005')).toMatchObject({ status: 'In review' });
    expect(offered(asked.wording)).toBe(false);
    as('Legal/Compliance Reviewer');
    /* GRD-005: the next signer reads "waiting on you". */
    expect(within(rowOf('CRQ-005')).getByTestId('claim-route')).toHaveTextContent('Signed by Creative Lead and VP of Brand, waiting on you');

    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-005' }));
    /* GRD-006: an approval carries a note on the evidence. */
    fireEvent.change(within(screen.getByTestId('decision-confirm')).getByLabelText(/Reason|Note/), { target: { value: 'Evidence read: proof and markets checked.' } });
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(request('CRQ-005')).toMatchObject({ status: 'Approved', claimId: expect.stringMatching(/^CLM-/) });
    expect(offered(asked.wording)).toBe(true);
  });
});
