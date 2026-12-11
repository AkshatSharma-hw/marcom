/**
 * The guardrails P1/P2 batch on Meridian: GRD-005, GRD-006, GRD-008 to GRD-016. Each
 * test proves the entry's Check, on the page where a test can see it.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { moduleRightsOf } from '@/data/enterprise/accessProfiles';
import { BRAND_COLLECTIONS, getBrandMarketSeed, type GuardrailRule } from '@/data/enterprise/brandMarket';
import { MISSING_PROOF_REFUSAL, claimDecisionBlock, getClaimRequestSeed, type ClaimRequest } from '@/data/enterprise/guardrailRequests';
import {
  GUARDRAILS_COLLECTIONS, canEditRule, claimCategoryHelp, getGuardrailsSeed, scanProhibitedWording, type RuleRecord,
} from '@/data/enterprise/guardrails';
import { brandHealthScopeNote, brandHealthTileView, getBrandHealthSeed } from '@/data/enterprise/guardrailsHealth';
import { RETIREMENT_WAITING, planRetirementRequest } from '@/data/enterprise/ruleRetirement';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const market = getBrandMarketSeed(PACK);
const requestSeed = getClaimRequestSeed(PACK);
const personNamed = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} in ${PACK}`);
  return found;
};
const brandOf = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const counsel = personNamed('Claims Counsel, Enterprise Legal');
const cmo = personNamed('Chief Marketing Officer, Meridian');
const creativeLead = people.find((p) => p.role === 'Creative Lead' && p.brandIds.includes(brandOf('Sparkle Dish'))) as (typeof people)[number];
const vpOfBrand = people.find((p) => p.role === 'VP of Brand' && p.brandIds.includes(brandOf('Sparkle Dish'))) as (typeof people)[number];

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const notes = () => storedRows<Notification>('notifications');
const confirmDialog = () => screen.getByTestId('decision-confirm');
const typeReason = (text: string) =>
  fireEvent.change(within(confirmDialog()).getByLabelText(/Reason|Note/), { target: { value: text } });
const requestRow = (id: string) =>
  screen.getAllByTestId('guardrails-requests-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const ruleRow = (id: string) =>
  screen.getAllByTestId('guardrails-rules-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Meridian guardrails batch (data)', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('GRD-008: the category help names consumer categories, not B2B', () => {
    expect(claimCategoryHelp(PACK)).toBe('Categories: product benefits, safety, pricing, environmental, comparative.');
  });

  it('GRD-009: the two register claims carry their own rules, and AST-009 records its claim', () => {
    const rule = (claimId: string) => market.rules.find((r) => r.claimId === claimId) as GuardrailRule;
    expect(rule('CLM-004')).toMatchObject({ wording: 'Dermatologist tested', condition: 'Only after CL-2026-012 is substantiated.' });
    expect(rule('CLM-005')).toMatchObject({ wording: 'Zero added sugar', condition: 'Only on Hearth Tea SKUs whose label states it (CL-2026-013).' });
    expect(market.rules.slice(0, 2).map((r) => r.wording)).toEqual(['guaranteed results', 'best in class']);
    const label = getGuardrailsSeed(PACK).assetClaims.find((o) => o.id === 'AST-009');
    expect(label).toMatchObject({ claimIds: ['CLM-005'], citedRuleIds: [rule('CLM-005').id], copy: 'Zero added sugar' });
  });

  it('GRD-010: no Meridian asset cites a rule that does not exist (AST-003 cites GRD-001)', () => {
    const ids = new Set(market.rules.map((r) => r.id));
    const overlays = getGuardrailsSeed(PACK).assetClaims;
    for (const o of overlays) for (const id of o.citedRuleIds) expect(ids.has(id), `${o.id} cites ${id}`).toBe(true);
    expect(overlays.find((o) => o.id === 'AST-003')?.citedRuleIds).toContain('GRD-001');
  });

  it('GRD-011: the Creative Lead reads "V + claim sign" on guardrails and edits no rule', () => {
    expect(moduleRightsOf('Creative Lead').find((r) => r.navKey === 'guardrails')).toMatchObject({ wording: 'V + claim sign', spelled: 'View, Approve', proposed: false });
    for (const b of db.brands) expect(canEditRule('Creative Lead', b.id, [b.id])).toBe(false);
  });

  it('GRD-012: the tile states the target, the change in points and the scope', () => {
    const seed = getBrandHealthSeed(PACK);
    const tile = brandHealthTileView(seed.studies, seed.weights[0], undefined, { target: 46, scopeNote: 'All brands' });
    expect(tile.targetText).toBe('46.0');
    expect(tile.status).not.toBe('No target');
    expect(tile.trend).not.toBeNull();
    expect(tile.trend?.text).toMatch(/pts vs Q\d \d{4}/);
    expect(brandHealthScopeNote(['Sparkle Dish', 'Silk Hair'], 5, 43)).toBe('Your brands: Silk Hair, Sparkle Dish (all brands: 43.0)');
    expect(brandHealthScopeNote(['A', 'B', 'C', 'D', 'E'], 5, 43)).toBe('All brands');
  });

  it('GRD-013: trackers sit in the goal markets and no provider is called Harbourline', () => {
    const studies = getBrandHealthSeed(PACK).studies;
    const marketOf = (brand: string) => studies.find((s) => s.brandId === brandOf(brand))?.marketId;
    expect(marketOf('Sparkle Dish')).toBe('REG-GB');
    expect(marketOf('Glow Pure')).toBe('REG-IN');
    expect(marketOf('Brightwash')).toBe('REG-GB');
    expect(studies.map((s) => s.provider).join(' ')).not.toMatch(/Harbourline/);
    expect(new Set(studies.map((s) => s.provider))).toEqual(new Set(['Brightline Consumer Panels', 'Northgate Research']));
  });

  it('GRD-015: a retirement asks Claims Counsel and leaves the ban in force', () => {
    const grd001 = market.rules[0];
    const plan = planRetirementRequest(grd001, { actor: cmo, reason: 'Superseded by the new claims policy.', at: DEMO_NOW_ISO, people });
    if (plan.ok === false) throw new Error(plan.error);
    expect(plan.notices).toEqual([expect.objectContaining({
      recipientStakeholderId: counsel.id,
      message: "Chief Marketing Officer, Meridian asked to retire GRD-001 (Prohibited claim 'guaranteed results'): Superseded by the new claims policy..",
    })]);
    const pending = { ...grd001, ...plan.patch };
    expect(scanProhibitedWording('Guaranteed results every wash', [pending])).toHaveLength(1);
    expect(scanProhibitedWording('Guaranteed results every wash', [{ ...pending, retirement: { ...plan.patch.retirement, approvedAt: DEMO_NOW_ISO } }])).toHaveLength(0);
    expect(planRetirementRequest(grd001, { actor: cmo, reason: 'short', at: DEMO_NOW_ISO, people })).toMatchObject({ ok: false });
  });
});

describe('Meridian guardrails batch (page)', () => {
  const page = (tab: string, role: Parameters<typeof mountPage>[2]) => {
    cleanup();
    mountPage(GuardrailsPage, `/guardrails?tab=${tab}`, role);
  };

  it('GRD-005 and GRD-006: Approve asks for the evidence and a note; the VP then reads "waiting on you"', () => {
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed);
    signIn(creativeLead.id);
    page('claims', 'Creative Lead');
    expect(screen.getByRole('tab', { name: /^Claim library \(\d+ in review\)$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve CRQ-001' }));
    const facts = within(confirmDialog()).getByTestId('claim-approve-facts');
    expect(facts).toHaveTextContent('Sparkle Dish removes dried-on grease in one wash');
    expect(within(facts).getByRole('button', { name: 'Open proof for CRQ-001' })).toBeInTheDocument();
    expect(facts).toHaveTextContent(/Markets.*India/);
    expect(facts).toHaveTextContent(/Expires/);
    /* No note: refused, nothing signed. */
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Approve' }));
    expect(confirmDialog()).toBeInTheDocument();
    expect(storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests).find((r) => r.id === 'CRQ-001')?.signOffs ?? []).toHaveLength(0);
    typeReason('Soak test report read; markets match the label.');
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Approve' }));
    expect(storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests).find((r) => r.id === 'CRQ-001')?.signOffs).toHaveLength(1);

    signIn(vpOfBrand.id);
    page('claims', 'VP of Brand');
    expect(within(requestRow('CRQ-001')).getByTestId('claim-route')).toHaveTextContent('Signed by Creative Lead, waiting on you');
  });

  it('GRD-006: a request with no proof attached cannot be signed', () => {
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed.map((r) => (r.id === 'CRQ-001' ? { ...r, proofLink: '' } : r)));
    signIn(creativeLead.id);
    page('claims', 'Creative Lead');
    /* Without proof the request cannot be signed at all: only Reject is offered. */
    expect(screen.queryByRole('button', { name: 'Approve CRQ-001' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reject CRQ-001' })).toBeInTheDocument();
    const bare = { ...(requestSeed.find((r) => r.id === 'CRQ-001') as ClaimRequest), proofLink: '' };
    expect(claimDecisionBlock(bare, { id: creativeLead.id, role: 'Creative Lead', brandIds: creativeLead.brandIds })).toBe(MISSING_PROOF_REFUSAL);
  });

  it('GRD-014: as VP of Brand "Open proof" opens a read-only sheet and never links to a restricted page', () => {
    page('claims', 'VP of Brand');
    const library = screen.getAllByTestId('guardrails-claims-row');
    for (const row of library) {
      for (const link of within(row).queryAllByRole('link')) expect(link.getAttribute('href')).not.toMatch(/^\/(governance|research)/);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Open proof for CLM-003' }));
    const sheet = screen.getByTestId('proof-sheet');
    expect(sheet).toHaveTextContent('Cuts through grease in cold water');
    expect(sheet).toHaveTextContent('INS-002');
    expect(sheet).toHaveTextContent(/Valid markets/);
    expect(sheet).toHaveTextContent(/Attached by/);
  });

  it('GRD-008: the category help on the page', () => {
    page('claims', 'VP of Brand');
    expect(screen.getByText('Categories: product benefits, safety, pricing, environmental, comparative.')).toBeInTheDocument();
  });

  it('GRD-009 and GRD-010: the rules list both claim rules and no asset cites GRD-404', () => {
    page('rules', 'VP of Brand');
    expect(screen.getByText('Only after CL-2026-012 is substantiated.')).toBeInTheDocument();
    expect(screen.getByText('Only on Hearth Tea SKUs whose label states it (CL-2026-013).')).toBeInTheDocument();
    expect(screen.queryByTestId('dangling-citations')).toBeNull();
    expect(document.body.textContent).not.toContain('GRD-404');
  });

  it('GRD-010: the asset check route column reads the live approval of an asset under review', () => {
    page('assets', 'CMO');
    const rows = screen.getAllByTestId('guardrails-assets-row');
    const inApproval = rows.filter((r) => /In approval: (Brand|Legal) approval, .+, (due|overdue since) /.test(r.textContent ?? ''));
    expect(inApproval.length).toBeGreaterThan(0);
    /* APR-028 (Requested, due Nov 3) is the open approval on AST-010 in the Approvals queue. */
    const ast010 = rows.find((r) => r.getAttribute('data-row-id') === 'AST-010') as HTMLElement;
    expect(ast010.textContent).toMatch(/In approval: (Brand|Legal) approval, .+, due Nov 3/);
  });

  it('GRD-012: each viewer sees the target, the change and the scope it covers', () => {
    page('rules', 'VP of Brand');
    const vpTile = screen.getAllByTestId('governed-tile')[0];
    expect(vpTile).toHaveTextContent(/target 46\.0/);
    expect(vpTile).toHaveTextContent(/pts vs Q\d 2026/);
    expect(within(vpTile).getByTestId('tile-scope')).toBeInTheDocument();
    /* N3 (report of 7 Dec): the Creative Lead now holds every brand with claims to sign, so the
       one-brand Brand Manager, Home Care is the viewer whose scope is part of the company. */
    localStorage.setItem('marcomm-user', 'STK-G09');
    page('rules', 'Brand Manager');
    const clTile = screen.getAllByTestId('governed-tile')[0];
    expect(within(clTile).getByTestId('tile-scope')).toHaveTextContent(/^Your brands: .+ \(all brands: \d+\.\d\)$/);
    localStorage.removeItem('marcomm-user');
  });

  it('GRD-015: as CMO "Retire rule" on GRD-001 asks a reason and waits on Claims Counsel, who is told and approves', () => {
    storeRows(BRAND_COLLECTIONS.rules, market.rules);
    page('rules', 'CMO');
    expect(within(ruleRow('GRD-001')).queryByRole('button', { name: 'Delete GRD-001' })).toBeNull();
    fireEvent.click(within(ruleRow('GRD-001')).getByRole('button', { name: 'Retire GRD-001' }));
    expect(confirmDialog()).toHaveTextContent("Retire GRD-001 'guaranteed results'?");
    expect(confirmDialog()).toHaveTextContent('Claims Counsel, Enterprise Legal must approve.');
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Retire' }));
    expect(confirmDialog()).toBeInTheDocument();
    typeReason('The corporate claims policy now covers this.');
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Retire' }));

    expect(within(ruleRow('GRD-001')).getByTestId('rule-retirement')).toHaveTextContent(RETIREMENT_WAITING);
    const stored = storedRows<RuleRecord>(BRAND_COLLECTIONS.rules);
    expect(scanProhibitedWording('Switch today for guaranteed results.', stored)).toHaveLength(1);
    expect(notes()).toContainEqual(expect.objectContaining({
      recipientStakeholderId: counsel.id,
      message: "Chief Marketing Officer, Meridian asked to retire GRD-001 (Prohibited claim 'guaranteed results'): The corporate claims policy now covers this..",
    }));

    page('rules', 'Legal/Compliance Reviewer');
    fireEvent.click(within(ruleRow('GRD-001')).getByRole('button', { name: 'Approve retirement of GRD-001' }));
    fireEvent.click(within(confirmDialog()).getByRole('button', { name: 'Approve retirement' }));
    expect(within(ruleRow('GRD-001')).getByTestId('rule-retirement')).toHaveTextContent(/^Retired /);
    expect(storedRows<RuleRecord>(BRAND_COLLECTIONS.rules).some((r) => r.id === 'GRD-001')).toBe(true);
  });

  it('GRD-015: an edit to GRD-002 tells Claims Counsel what changed', () => {
    storeRows(BRAND_COLLECTIONS.rules, market.rules);
    page('rules', 'CMO');
    fireEvent.click(within(ruleRow('GRD-002')).getByRole('button', { name: 'Edit GRD-002' }));
    fireEvent.change(screen.getByLabelText(/Condition/), { target: { value: 'Unless a current approved claim in that market proves it.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(notes()).toContainEqual(expect.objectContaining({
      recipientStakeholderId: counsel.id,
      message: "Chief Marketing Officer, Meridian changed GRD-002 on Oct 31, 2026: Prohibited claim 'best in class', Unless a current approved claim proves it. → Prohibited claim 'best in class', Unless a current approved claim in that market proves it..",
    }));
  });

  it('GRD-016: as either Brand Manager the "New rule" toast names the id of the row it stored', () => {
    for (const name of ['Brand Manager, Beauty & Personal Care', 'Brand Manager, Home Care']) {
      localStorage.clear();
      storeRows(BRAND_COLLECTIONS.rules, market.rules);
      const success = vi.spyOn(toast, 'success');
      signIn(personNamed(name).id);
      page('rules', 'Brand Manager');
      fireEvent.click(screen.getAllByRole('button', { name: 'New rule' })[0]);
      fireEvent.change(screen.getByLabelText(/Wording/), { target: { value: 'instant miracle repair' } });
      fireEvent.change(screen.getByLabelText(/Condition/), { target: { value: 'Never.' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
      const created = storedRows<RuleRecord>(BRAND_COLLECTIONS.rules).find((r) => r.wording === 'instant miracle repair') as RuleRecord;
      expect(created.id).toBe('GRD-011');
      const message = String(success.mock.calls.at(-1)?.[0]);
      expect(message.startsWith(`${created.id} added: Prohibited claim for `)).toBe(true);
      expect(message).toContain("'instant miracle repair'");
      success.mockRestore();
    }
  });
});
