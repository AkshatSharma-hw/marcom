/**
 * Testing report of 7 Dec 2026, priority 5 (claim lifecycle) on Meridian: R15, R47-R55 and the
 * new problems N1, N3 and N4. Each test performs the report's "How to reproduce" as the named
 * identity and asserts the corrected behaviour, then tries the obvious way around the fix.
 * The signing order stays Creative Lead, then VP of Brand, then Claims Counsel (R12-R14).
 */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { routablePeople } from '@/data/enterprise/access';
import { getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import { CLAIM_HOLDS_COLLECTION, type ClaimHold } from '@/data/enterprise/claimWithdrawal';
import {
  assetCheckInput, assetStage, buildUsageIndex, campaignsUsing, decideAssetReview, retirementCandidates,
  reviewApprovalBlock, rightsLapseHolds, submitAsset, validateAssetDraft, emptyAssetDraft,
  type AssetDraft, type AssetReview, type DamAsset,
} from '@/data/enterprise/dam';
import { publishCheck } from '@/data/enterprise/dxp';
import {
  claimDecisionBlock, claimRouteStatus, claimSignerFor, getClaimRequestSeed, planClaimDecision, validateClaimRequest,
  type ClaimRequest,
} from '@/data/enterprise/guardrailRequests';
import {
  GUARDRAILS_COLLECTIONS, claimWordingIn, scanGreenWording, type ClaimRecord,
} from '@/data/enterprise/guardrails';
import {
  SAME_REVIEWER_REFUSAL, assignedReviewers, getLocalizationSeed, marketBlock, passWrites, validateReviewerRow,
  type TranslationTask,
} from '@/data/enterprise/localization';
import { SOCIAL_COLLECTIONS, getSocialSeed, type SocialPost } from '@/data/enterprise/social';
import { checklistBlock, libraryStatusOf } from '@/data/enterprise/assetRegister';
import { getPackDB } from '@/data/seed';
import type { AppRole, ContentVersion, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ContentDetail from '@/pages/ContentDetail';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { aiService } from '@/services/ai';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => {
  const found = people.find((p) => p.id === id);
  if (!found) throw new Error(`No ${id} in ${PACK}`);
  return found;
};
const HEAD_OF_BRAND = person('STK-006');
const COUNSEL = person('STK-003');
const CREATIVE_LEAD = person('STK-O17');
const VP_OF_BRAND = person('STK-O02');
const BM_HOME_CARE = person('STK-G09');
const POS_DESIGNER = person('STK-O13');
const actorOf = (p: { id: string; role: string; brandIds: readonly string[] }) => ({ id: p.id, role: p.role as AppRole, brandIds: p.brandIds });

const library = getBrandMarketSeed(PACK).claims as ClaimRecord[];
const requestSeed = getClaimRequestSeed(PACK);
/* CRQ-008 as the testers left it: "Carbon-neutral thanks to offsets", approved UK only. */
const CLM_010: ClaimRecord = {
  id: 'CLM-010', wording: 'Carbon-neutral thanks to offsets', brandId: 'BRD-004', ownerScope: 'Brand', overrideAllowed: false,
  status: 'Approved', proofLink: '/research?insight=INS-014', markets: ['REG-GB'], expiresOn: '2027-09-30', personaIds: [],
  category: 'Environmental',
};
const noticeCtx = {
  people,
  brandName: (id: string) => db.brands.find((b) => b.id === id)?.name ?? 'Corporate',
  marketCode: (id: string) => id.replace('REG-', ''),
  at: '2026-12-07T10:00:00Z',
};

const signAll = (request: ClaimRequest, signers: readonly { id: string; role: string; brandIds: readonly string[] }[], claims: ClaimRecord[]) => {
  let current = request;
  let last: ReturnType<typeof planClaimDecision> | null = null;
  for (const signer of signers) {
    last = planClaimDecision(current, 'Approved', actorOf(signer), { ...noticeCtx, claims, newClaimId: 'CLM-099', reason: 'Evidence read: proof and markets checked.' });
    if (last.ok === false) throw new Error(`${signer.id}: ${last.error}`);
    current = { ...current, ...last.requestPatch };
  }
  return { request: current, plan: last };
};

const confirmIn = () => screen.getByTestId('decision-confirm');
const mountAs = (role: AppRole, userId: string, path = '/guardrails?tab=claims') => {
  localStorage.setItem('marcomm-user', userId);
  return mountPage(GuardrailsPage, path, role);
};
const requests = () => storedRows<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests);
const claims = () => storedRows<ClaimRecord>(BRAND_COLLECTIONS.claims);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Priority 5: the claim lifecycle on Meridian', () => {
  it('runs on Meridian with the named people', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(HEAD_OF_BRAND.role).toBe('Brand Manager');
    expect(COUNSEL.role).toBe('Legal/Compliance Reviewer');
  });

  it('R15: the Head of Brand adding India to UK-only CLM-010 raises a request for the signers; the claim stays UK only', () => {
    storeRows(BRAND_COLLECTIONS.claims, [...library, CLM_010]);
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed);
    mountAs('Brand Manager', HEAD_OF_BRAND.id);
    fireEvent.click(screen.getByRole('button', { name: 'Set applicability of CLM-010' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'India' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));

    expect(screen.queryByText('CLM-010 applicability saved')).toBeNull();
    expect(claims().find((c) => c.id === 'CLM-010')?.markets).toEqual(['REG-GB']);
    const asked = requests().find((r) => r.changesClaimId === 'CLM-010') as ClaimRequest;
    expect(asked).toMatchObject({ kind: 'Applicability', status: 'In review', requestedByStakeholderId: HEAD_OF_BRAND.id });
    expect(asked.markets).toEqual(['REG-GB', 'REG-IN']);
    expect(claimRouteStatus(asked)).toBe('Waiting on Creative Lead');

    /* The way around: the raiser cannot sign it, and Counsel cannot sign ahead of the brand. */
    expect(claimDecisionBlock(asked, actorOf(HEAD_OF_BRAND))).toMatch(/This needs|someone else/);
    expect(claimDecisionBlock(asked, actorOf(COUNSEL))).toBe('Waiting on Creative Lead.');
    /* Only all three signatures widen the claim. */
    const { plan } = signAll(asked, [CREATIVE_LEAD, VP_OF_BRAND, COUNSEL], [...library, CLM_010]);
    expect(plan && plan.ok && plan.claimPatch).toEqual({ id: 'CLM-010', patch: { markets: ['REG-GB', 'REG-IN'], personaIds: [] } });
  });

  it('R47: Claims Counsel renewing withdrawn CLM-009 with a date sends it to the Creative Lead and the VP of Brand; it stays withdrawn', () => {
    storeRows(BRAND_COLLECTIONS.claims, library);
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed);
    mountAs('Legal/Compliance Reviewer', COUNSEL.id);
    fireEvent.click(screen.getByRole('button', { name: 'Renew CLM-009' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('New expiry date'), { target: { value: '2027-11-30' } });
    /* No reason: refused, nothing raised. */
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));
    expect(requests().some((r) => r.changesClaimId === 'CLM-009')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Reason and new evidence/), { target: { value: 'New supplier audit on file, see INS-014.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for signature' }));

    expect(screen.queryByText('CLM-009 approved again')).toBeNull();
    expect(claims().find((c) => c.id === 'CLM-009')?.status).toBe('Withdrawn');
    const asked = requests().find((r) => r.changesClaimId === 'CLM-009') as ClaimRequest;
    expect(asked).toMatchObject({ kind: 'Renewal', status: 'In review', expiresOn: '2027-11-30' });
    expect(claimRouteStatus(asked)).toBe('Signed by Claims Counsel, waiting on Creative Lead');
    /* Counsel cannot finish their own renewal, nor the VP sign before the Creative Lead. */
    expect(claimDecisionBlock(asked, actorOf(COUNSEL))).not.toBeNull();
    expect(claimDecisionBlock(asked, actorOf(VP_OF_BRAND))).toBe('Waiting on Creative Lead.');
    const { plan } = signAll(asked, [CREATIVE_LEAD, VP_OF_BRAND], library);
    expect(plan && plan.ok && plan.claimPatch?.patch).toMatchObject({ status: 'Approved', expiresOn: '2027-11-30' });
  });

  it('R48: withdrawing CLM-006 asks a reason, tells the owners, and holds AST-008 and the post that cites it', () => {
    const post = { ...getSocialSeed(PACK).posts[0], id: 'PST-BW-1', brandId: 'BRD-004', status: 'Scheduled', copy: 'Keeps colours bright for 30 washes. Brightwash Colour Care.' } as SocialPost;
    storeRows(BRAND_COLLECTIONS.claims, library);
    storeRows(SOCIAL_COLLECTIONS.posts, [...getSocialSeed(PACK).posts, post]);
    mountAs('Legal/Compliance Reviewer', COUNSEL.id);
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw CLM-006' }));
    expect(confirmIn()).toHaveTextContent('AST-008');
    fireEvent.click(within(confirmIn()).getByRole('button', { name: 'Withdraw' }));
    expect(claims().find((c) => c.id === 'CLM-006')?.status).toBe('Approved');
    fireEvent.change(within(confirmIn()).getByLabelText(/Reason/), { target: { value: 'The wash study was withdrawn by the lab.' } });
    fireEvent.click(within(confirmIn()).getByRole('button', { name: 'Withdraw' }));

    expect(claims().find((c) => c.id === 'CLM-006')).toMatchObject({ status: 'Withdrawn', withdrawal: { reason: 'The wash study was withdrawn by the lab.' } });
    const ast008 = storedRows<ManagedAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === 'AST-008') as ManagedAsset;
    expect(ast008.status).toBe('Held');
    expect(libraryStatusOf(assetStage(ast008, []), true)).toBe('Held');
    expect(storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.id === 'PST-BW-1')?.status).toBe('Held');
    const holds = storedRows<ClaimHold>(CLAIM_HOLDS_COLLECTION);
    expect(holds.map((h) => h.id)).toEqual(expect.arrayContaining(['HLD-CLM-006-AST-008', 'HLD-CLM-006-PST-BW-1']));
    const notices = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-CLM-CLM-006'));
    expect(notices.some((n) => n.message.includes('AST-008'))).toBe(true);
    expect(notices.some((n) => n.message.includes('PST-BW-1') && n.message.includes('The wash study was withdrawn by the lab.'))).toBe(true);
    /* A held asset cannot be approved back onto a channel while its claim is withdrawn. */
    expect(reviewApprovalBlock(ast008 as DamAsset, claims())).toMatch(/CLM-006 was withdrawn/);
  });

  it('R49: the exact wording of a withdrawn claim is refused when proposed again, however it is typed', () => {
    const withdrawn = library.map((c) => (c.id === 'CLM-005'
      ? { ...c, status: 'Withdrawn' as const, withdrawal: { at: '2026-12-01T09:00:00Z', byStakeholderId: COUNSEL.id, reason: 'Label complaints upheld.' } }
      : c));
    storeRows(BRAND_COLLECTIONS.claims, withdrawn);
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed);
    mountAs('Brand Manager', HEAD_OF_BRAND.id);
    fireEvent.click(screen.getAllByRole('button', { name: 'Propose claim' })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Claim wording'), { target: { value: 'ZERO  added​ sugar!' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to legal' }));
    expect(within(dialog).getAllByText(/is the wording of CLM-005, withdrawn/).length).toBeGreaterThan(0);
    expect(requests()).toHaveLength(requestSeed.length);

    /* For Hearth Tea itself, the same words already in the library or waiting are refused too. */
    const draft = { kind: 'New claim' as const, wording: 'Zero added sugar', brandId: 'BRD-003', category: 'Product benefits' as const,
      proofLink: '/assets/AST-009', markets: ['REG-US'], personaIds: [], expiresOn: '2027-11-30' };
    expect(validateClaimRequest(draft, { claims: library, actorBrandIds: HEAD_OF_BRAND.brandIds, edb, requests: requestSeed }).wording)
      .toMatch(/already CLM-005/);
  });

  it('R50: green wording is flagged by the scan, the claim request and the POL-004 content check', () => {
    storeRows(BRAND_COLLECTIONS.claims, library);
    mountAs('Brand Manager', HEAD_OF_BRAND.id, '/guardrails?tab=assets');
    const scan = screen.getByLabelText('Scan text for prohibited wording');
    for (const text of ['Carbon neutral laundry', 'Carbonneutral laundry', 'CO₂ neutral laundry', 'Carbon​neutral laundry', 'Eco-friendly and 100% recyclable']) {
      fireEvent.change(scan, { target: { value: text } });
      const result = screen.getByTestId('scan-result');
      expect(result, text).toHaveTextContent('POL-004');
      expect(result, text).not.toHaveTextContent('No prohibited wording found');
    }
    expect(scanGreenWording('Carbon-neutral thanks to offsets').map((h) => h.kind)).toEqual(['absolute', 'offset']);

    /* A claim request in another category is refused until it is filed as Environmental. */
    const draft = { kind: 'New claim' as const, wording: 'Brightwash is eco-friendly', brandId: 'BRD-004', category: 'Product benefits' as const,
      proofLink: '/research?insight=INS-014', markets: ['REG-GB'], personaIds: [], expiresOn: '2027-11-30' };
    expect(validateClaimRequest(draft, { claims: library, actorBrandIds: HEAD_OF_BRAND.brandIds, edb }).category).toMatch(/POL-004.*Environmental/);
    expect(validateClaimRequest({ ...draft, category: 'Environmental' }, { claims: library, actorBrandIds: HEAD_OF_BRAND.brandIds, edb }).category).toBeUndefined();

    /* POL-004 runs the environmental check on Meridian, not the alt-text one. */
    const brand = db.brands.find((b) => b.id === 'BRD-004');
    if (!brand) throw new Error('no Brightwash');
    const result = aiService.reviewContent(
      { title: 'Laundry', body: 'Our carbon neutral formula comes in a 100% recyclable bottle image.', brand, classification: 'Public' },
      db.policies,
      { db },
    );
    const pol004 = result.findings.filter((f) => f.policyId === 'POL-004');
    expect(pol004.length).toBeGreaterThan(0);
    expect(pol004.every((f) => f.ruleId === 'environmental-claim')).toBe(true);
    expect(pol004.some((f) => f.severity === 'block')).toBe(true);
  });

  it('R51: the DXP publish check blocks a page saying "Dermatologist tested" while CLM-004 is pending', () => {
    const page = { id: 'ENT-T', slug: 'glow-pure-serum', seoTitle: 'Glow Pure serum', seoDescription: 'Dermatologist tested serum.', outline: '' };
    const check = publishCheck({
      brandId: 'BRD-002',
      fields: { body: 'Glow Pure Serum. Dermatologist tested.' },
      type: { fields: [] },
      page: page as Parameters<typeof publishCheck>[0]['page'],
      rules: [],
      entries: [],
      claims: library,
    });
    expect(check.blocked).toBe(true);
    expect(check.guardrail.some((g) => g.ruleId === 'CLM-004' && /in review/.test(g.message))).toBe(true);
    /* Another brand's approved claim does not make it pass either. */
    const borrowed = publishCheck({ brandId: 'BRD-002', fields: { body: 'Keeps colours bright for 30 washes' }, type: { fields: [] }, page: page as Parameters<typeof publishCheck>[0]['page'], rules: [], entries: [], claims: library });
    expect(borrowed.guardrail.some((g) => g.ruleId === 'CLM-006')).toBe(true);
  });

  it('R52: AST-015 cites CLM-006 (IN, GB) and cannot be approved for the US or Brazil', () => {
    const ast015 = getChannelCreativeSeed(PACK).assets.find((a) => a.id === 'AST-015') as DamAsset;
    expect(ast015.claimIds).toEqual(['CLM-006']);
    expect(ast015.markets.every((m) => ['REG-IN', 'REG-GB'].includes(m))).toBe(true);
    const widened = { ...ast015, markets: ['REG-IN', 'REG-GB', 'REG-US', 'REG-BR'] };
    expect(reviewApprovalBlock(widened, library)).toBe('CLM-006 is valid only in IN, GB; this asset is also set for US, BR. Narrow the markets or cite a claim that covers them.');
  });

  it('R53: Claims Counsel cannot be both culture reviewer and legal on the pt-BR task', () => {
    expect(validateReviewerRow({ reviewerId: COUNSEL.id, legalId: COUNSEL.id }).reviewerId).toBe(SAME_REVIEWER_REFUSAL);
    const brazil = getLocalizationSeed(PACK).markets.find((m) => m.locale === 'pt-BR');
    if (!brazil) throw new Error('no pt-BR market');
    const rows = [{ id: brazil.id, reviewerId: COUNSEL.id, legalId: COUNSEL.id }];
    expect(assignedReviewers(brazil.id, 'BRD-005', rows, people)).toMatchObject({ legalId: COUNSEL.id });
    expect(assignedReviewers(brazil.id, 'BRD-005', rows, people).reviewerId).not.toBe(COUNSEL.id);
    const entry = { id: 'ENT-X', brandId: 'BRD-005', locale: 'en-GB' };
    expect(marketBlock({ market: { ...brazil, id: brazil.id }, entry, reviewers: [{ id: brazil.id, reviewerId: '', legalId: COUNSEL.id }], people, tasks: [] }))
      .toMatch(/no local reviewer/);
    /* A task stored with Counsel in both lanes: ticking all three and approving is refused. */
    const task = { ...getLocalizationSeed(PACK).tasks[0], reviewerId: COUNSEL.id, legalId: COUNSEL.id, status: 'In review', signOffs: {} } as TranslationTask;
    expect(passWrites({ task, actorId: COUNSEL.id, ticked: ['culture', 'claims', 'legal'] }).error).toBe(SAME_REVIEWER_REFUSAL);
  });

  it('R54: simulating 2026-12-16 lists AST-010 for its lapsed talent release, and holds the live content using it', () => {
    const register = getChannelCreativeSeed(PACK).assets;
    const usage = buildUsageIndex(db);
    const ctx = { claims: library, campaignsOf: (id: string) => campaignsUsing(id, usage, db.campaigns), records: [] };
    const found = retirementCandidates(register, ctx, '2026-12-16').find((c) => c.assetId === 'AST-010');
    expect(found).toMatchObject({ reason: 'Rights lapsed' });
    expect(found?.detail).toMatch(/talent release/);
    const ast010 = register.find((a) => a.id === 'AST-010') as ManagedAsset;
    const plan = rightsLapseHolds(ast010, usage, db.contents, 'STK-002');
    expect(plan.contentPatches.length).toBeGreaterThan(0);
    expect(plan.contentPatches.every((p) => p.patch.status === 'Rework')).toBe(true);
    expect(plan.holds.every((h) => h.label === 'Held: usage rights ended (AST-010)')).toBe(true);
  });

  it('R55: refining CNT-009 with nothing ticked keeps the claim and its disclaimers; the copy can be edited by hand', () => {
    /* The Content Lead holds Hearth Tea for this, as the tester did. */
    holdEveryBrand('Content Manager');
    localStorage.setItem('marcomm-role', 'Content Manager');
    render(
      <MemoryRouter initialEntries={['/content/CNT-009']}>
        <RoleProvider><ScopeProvider><DataProvider><TooltipProvider>
          <Routes><Route path="/content/:id" element={<ContentDetail />} /></Routes>
        </TooltipProvider></DataProvider></ScopeProvider></RoleProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Refine current version/ }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByTestId('refine-mandatory').length).toBeGreaterThanOrEqual(3);
    fireEvent.change(within(dialog).getByLabelText('Feedback'), { target: { value: 'Shorter, please.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refine into a new version' }));
    const refined = storedRows<ContentVersion>('contentVersions').filter((v) => v.contentId === 'CNT-009' && v.provenance?.source === 'refinement').at(-1);
    expect(refined?.body).toContain('Not a low-calorie food.');
    expect(refined?.body).toContain('See the nutrition panel for sugar content.');
    expect(refined?.body).toContain('Zero added sugar.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit copy' }));
    dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Copy'), { target: { value: 'Hearth Tea Classic. Just tea, the way you like it.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save as new version' }));
    const edited = storedRows<ContentVersion>('contentVersions').find((v) => v.contentId === 'CNT-009' && v.provenance?.source === 'manual');
    expect(edited).toMatchObject({ aiGenerated: false, body: 'Hearth Tea Classic. Just tea, the way you like it.' });
  });

  it('N1: an asset whose copy carries claim wording cannot be marked "No claim" and never reaches the Brand Manager alone', () => {
    const copy = 'Dermatologist tested. In a 100% recyclable pack.';
    expect(claimWordingIn(copy, library).map((h) => h.claimId ?? h.found)).toEqual(expect.arrayContaining(['CLM-004', '100% recyclable']));
    /* As the POS Material Designer, India: upload with that copy and "No claim" ticked. */
    const draft = { ...emptyAssetDraft('BRD-001'), name: 'shelf-strip.png', kind: 'Pack shot' as AssetDraft['kind'], noClaim: true, copy, markets: ['REG-IN'] };
    expect(validateAssetDraft(draft, { claims: library, channelKinds: ['retail-media'] }).claimIds).toMatch(/cannot be marked "No claim"/);
    /* Stored that way anyway: submitting routes it to full review, with nobody approving alone. */
    const stored = { ...getChannelCreativeSeed(PACK).assets.find((a) => a.brandId === 'BRD-001'), claimIds: [], noClaim: true, copy, status: 'Intake', uploadedByStakeholderId: POS_DESIGNER.id } as DamAsset;
    const made = submitAsset(stored, assetCheckInput(stored), { rules: [], claims: library }, POS_DESIGNER.id, undefined, { brandApproverId: BM_HOME_CARE.id });
    expect(made.review.route).toBe('Full review');
    expect(made.review.approverStakeholderId).toBeUndefined();
    expect(made.review.conflicts.some((c) => c.kind === 'Claim wording')).toBe(true);
    /* And the Brand Manager, Home Care, cannot approve it. */
    expect(reviewApprovalBlock(stored, library)).toMatch(/cannot be marked "No claim"/);
  });

  it('N3: CRQ-002 and CRQ-003 reach a Creative Lead who holds Glow Pure and Hearth Tea', () => {
    expect(CREATIVE_LEAD.brandIds).toEqual(expect.arrayContaining(['BRD-002', 'BRD-003', 'BRD-004']));
    for (const id of ['CRQ-002', 'CRQ-003']) {
      const request = requestSeed.find((r) => r.id === id) as ClaimRequest;
      expect(claimSignerFor(request, 'Creative Lead', people)?.id).toBe(CREATIVE_LEAD.id);
      expect(claimDecisionBlock(request, actorOf(CREATIVE_LEAD))).toBeNull();
    }
    storeRows(BRAND_COLLECTIONS.claims, library);
    storeRows(GUARDRAILS_COLLECTIONS.claimRequests, requestSeed);
    mountAs('Creative Lead', CREATIVE_LEAD.id);
    expect(screen.getByRole('button', { name: 'Approve CRQ-002' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve CRQ-003' })).toBeInTheDocument();
  });

  it('N4: on the asset library the VP of Brand cannot sign a claim asset before the Creative Lead', () => {
    const asset = getChannelCreativeSeed(PACK).assets.find((a) => a.id === 'AST-019') as DamAsset;
    const review: AssetReview = {
      id: 'REV-N4', assetId: asset.id, version: asset.version, route: 'Full review', reason: '', conflicts: [], state: 'In review',
      submittedOn: '2026-12-07T09:00:00Z', submittedByStakeholderId: 'STK-O19', decidedOn: '', decidedByStakeholderId: '', note: '',
    };
    expect(checklistBlock(review, asset, { id: VP_OF_BRAND.id, role: 'VP of Brand' })).toBe('Waiting on Creative Lead.');
    expect(decideAssetReview(review, asset, 'Approved', { id: VP_OF_BRAND.id, role: 'VP of Brand' }, '')).toEqual({ ok: false, error: 'Waiting on Creative Lead.' });
    const first = decideAssetReview(review, asset, 'Approved', { id: CREATIVE_LEAD.id, role: 'Creative Lead' }, '');
    if (first.ok === false) throw new Error(first.error);
    expect(first.released).toBe(false);
    const second = decideAssetReview({ ...review, ...first.patch }, asset, 'Approved', { id: VP_OF_BRAND.id, role: 'VP of Brand' }, '');
    expect(second).toMatchObject({ ok: true, released: true });
  });
});
