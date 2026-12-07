/**
 * AGOV-004 on Meridian. A review chain edit is a proposal, the ADMIN-003 rule on Approval
 * governance > Chains: legal stages wait on Claims Counsel, brand stages on the VP of
 * Brand, the rest on the CMO; the chain does not move until each has approved; the
 * approver is told when it is raised and each reviewer added or removed when it applies.
 * Only the CMO and the Head of Brand edit. The Brand Managers and the Platform Admin read.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  APPROVAL_GOV_COLLECTIONS, canEditChain, draftFromChain, getApprovalGovSeed, headOfBrandId, type ApprovalChain, type GovActor,
} from '@/data/enterprise/approvalGov';
import {
  BRAND_CHAIN_APPROVER, CHAIN_CHANGE_COLLECTION, awaitingText, decideChainChange, proposeChainChange, type ChainChange,
} from '@/data/enterprise/chainChange';
import { LEGAL_APPROVER_ROLE } from '@/data/enterprise/execution';
import { CONFIG_APPROVER_ROLES, OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const brandOf = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const SPARKLE = brandOf('Sparkle Dish');

const head = byName('Head of Brand');
const cmo = byName('Chief Marketing Officer');
const counsel = byName('Claims Counsel');
const vpBrand = byName('VP of Brand');
const chiefExec = byName('Chief Executive');
const homeCare = byName('Brand Manager, Home Care');
const beauty = byName('Brand Manager, Beauty & Personal Care');
const admin = byName('Marketing Technology Admin');

const actorOf = (p: typeof head): GovActor => ({ role: p.role, stakeholderId: p.id, brandIds: p.brandIds });
const chains = getApprovalGovSeed(PACK).chains;
const legalChain = chains.find((c) => c.brandId === SPARKLE && c.category === 'Proposal legal review') as ApprovalChain;

const propose = (who: typeof head, chain: ApprovalChain, over: Partial<ReturnType<typeof draftFromChain>>, changes: ChainChange[] = []) =>
  proposeChainChange({
    id: 'CCH-001', chain, draft: { ...draftFromChain(chain), ...over }, actor: actorOf(who), people, changes,
    brandName: 'Sparkle Dish', at: DEMO_NOW_ISO, headId: head.id,
  });

const proposed = (who: typeof head, chain: ApprovalChain, over: Partial<ReturnType<typeof draftFromChain>>) => {
  const result = propose(who, chain, over);
  if (result.ok === false) throw new Error(JSON.stringify(result.errors));
  return result;
};

const decide = (change: ChainChange, who: typeof head, decision: 'Approved' | 'Rejected', note = '') =>
  decideChainChange({ change, decision, actor: { id: who.id, role: who.role }, note, at: DEMO_NOW_ISO, people, brandName: 'Sparkle Dish' });

describe('AGOV-004: the rules', () => {
  it('runs on Meridian, where Sparkle Dish has a proposal legal review chain naming Claims Counsel', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(legalChain.reviewers[0]).toMatchObject({ label: 'Legal review', stakeholderId: counsel.id });
    expect(CONFIG_APPROVER_ROLES).toContain(BRAND_CHAIN_APPROVER);
  });

  it('lets the CMO and the Head of Brand edit, and not the Brand Managers or the Platform Admin', () => {
    expect(headOfBrandId(PACK)).toBe(head.id);
    expect(canEditChain(actorOf(head), SPARKLE, head.id)).toBe(true);
    expect(canEditChain(actorOf(cmo), SPARKLE, head.id)).toBe(true);
    for (const reader of [homeCare, beauty, admin, counsel]) expect(canEditChain(actorOf(reader), reader.brandIds[0] ?? SPARKLE, head.id), reader.name).toBe(false);
    expect(propose(homeCare, legalChain, { deadlineHours: '72' })).toMatchObject({ ok: false, errors: { reviewers: /Only the CMO and the Head of Brand/ } });
  });

  it('a legal reviewer change waits on Claims Counsel, who is told, and the chain is not written', () => {
    const { change, notices } = proposed(head, legalChain, { reviewerIds: [cmo.id, legalChain.reviewers[1].stakeholderId] });
    expect(change.approvers).toEqual([{ role: LEGAL_APPROVER_ROLE, stakeholderId: counsel.id }]);
    expect(awaitingText(change, people)).toBe('Change awaiting approval by Claims Counsel, Enterprise Legal');
    expect(notices).toEqual([
      expect.objectContaining({
        recipientStakeholderId: counsel.id,
        message: `Head of Brand, Meridian proposed a change to Proposal legal review chain for Sparkle Dish: Legal review reviewer Claims Counsel, Enterprise Legal → Chief Marketing Officer, Meridian. Approve or reject.`,
      }),
    ]);
    expect(change.status).toBe('Waiting');
  });

  it('a brand stage waits on the VP of Brand, a deadline on the CMO, and a CMO\'s own deadline on the CMO\'s manager', () => {
    const brand = proposed(head, legalChain, { reviewerIds: [counsel.id, head.id] }).change;
    expect(brand.approvers).toEqual([{ role: BRAND_CHAIN_APPROVER, stakeholderId: vpBrand.id }]);
    const both = proposed(head, legalChain, { reviewerIds: [cmo.id, legalChain.reviewers[1].stakeholderId], deadlineHours: '72' }).change;
    expect(both.approvers.map((a) => a.stakeholderId)).toEqual([counsel.id, cmo.id]);
    expect(both.summary).toBe('Legal review reviewer Claims Counsel, Enterprise Legal → Chief Marketing Officer, Meridian, deadline 48 h → 72 h');
    const own = proposed(cmo, legalChain, { deadlineHours: '72' }).change;
    expect(own.approvers).toEqual([{ role: 'Executive', stakeholderId: chiefExec.id }]);
  });

  it('refuses a second change while one waits, and a save that changes nothing', () => {
    const { change } = proposed(head, legalChain, { deadlineHours: '72' });
    expect(propose(head, legalChain, { deadlineHours: '96' }, [change])).toMatchObject({ ok: false, errors: { reviewers: /already awaiting approval by Chief Marketing Officer/ } });
    expect(propose(head, legalChain, {})).toMatchObject({ ok: false, errors: { reviewers: 'Change something before saving the chain.' } });
  });

  it('only the named approver decides; on approval the chain changes and each reviewer added or removed is told', () => {
    const { change } = proposed(head, legalChain, { reviewerIds: [cmo.id, legalChain.reviewers[1].stakeholderId] });
    expect(decide(change, head, 'Approved')).toEqual({ ok: false, error: OWN_DECISION_REFUSAL });
    expect(decide(change, homeCare, 'Approved').ok).toBe(false);
    expect(decide(change, vpBrand, 'Approved').ok).toBe(false);
    const outcome = decide(change, counsel, 'Approved');
    if (outcome.ok === false) throw new Error(outcome.error);
    expect(outcome.patch.status).toBe('Approved');
    expect(outcome.chainPatch?.reviewers?.[0].stakeholderId).toBe(cmo.id);
    expect(outcome.notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [counsel.id, 'The Proposal legal review chain for Sparkle Dish changed on Oct 31, 2026: Legal review reviewer Claims Counsel, Enterprise Legal → Chief Marketing Officer, Meridian.'],
      [cmo.id, 'The Proposal legal review chain for Sparkle Dish changed on Oct 31, 2026: Legal review reviewer Claims Counsel, Enterprise Legal → Chief Marketing Officer, Meridian.'],
    ]);
  });

  it('a change with two parts applies only after both approvers sign; a rejection needs a reason and tells the proposer', () => {
    const { change } = proposed(head, legalChain, { reviewerIds: [cmo.id, legalChain.reviewers[1].stakeholderId], deadlineHours: '72' });
    const first = decide(change, counsel, 'Approved');
    if (first.ok === false) throw new Error(first.error);
    expect(first.chainPatch).toBeUndefined();
    expect(first.patch.status).toBeUndefined();
    const halfway = { ...change, ...first.patch };
    expect(awaitingText(halfway, people)).toBe('Change awaiting approval by Chief Marketing Officer, Meridian');
    expect(decide(halfway, counsel, 'Approved').ok).toBe(false);
    expect(decide(halfway, cmo, 'Rejected')).toEqual({ ok: false, error: 'Say why this change is rejected.' });
    const rejected = decide(halfway, cmo, 'Rejected', 'Keep counsel on proposals this quarter.');
    if (rejected.ok === false) throw new Error(rejected.error);
    expect(rejected.chainPatch).toBeUndefined();
    expect(rejected.notices[0]).toMatchObject({ recipientStakeholderId: head.id, message: expect.stringContaining('Keep counsel on proposals this quarter.') });
  });
});

describe('AGOV-004 on the page', () => {
  const signInAs = (who: typeof head): AppRole => {
    localStorage.setItem('marcomm-user', who.id);
    return who.role;
  };
  const editName = `Edit Proposal legal review chain for Sparkle Dish`;
  const legalNow = () => (storedRows<ApprovalChain>(APPROVAL_GOV_COLLECTIONS.chains).find((c) => c.id === legalChain.id) ?? legalChain).reviewers[0].stakeholderId;

  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('as Head of Brand, changing the legal reviewer leaves the chain unchanged, reads who it waits on, and reaches Claims Counsel', async () => {
    mountPage(ApprovalGovernancePage, '/approval-governance?tab=chains', signInAs(head));
    fireEvent.click(await screen.findByRole('button', { name: editName }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Legal review' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: `${cmo.name}, ${cmo.role}` }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save chain' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(screen.getByTestId('chain-change-pending')).toHaveTextContent('Change awaiting approval by Claims Counsel, Enterprise Legal');
    expect(screen.queryByRole('button', { name: editName })).not.toBeInTheDocument();
    await waitFor(() => expect(storedRows<ChainChange>(CHAIN_CHANGE_COLLECTION)).toHaveLength(1));
    expect(legalNow()).toBe(counsel.id);
    const bell = storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === counsel.id && n.id.startsWith('NTF-CHN-'));
    expect(bell).toHaveLength(1);
    expect(bell[0].message).toMatch(/^Head of Brand, Meridian proposed a change to Proposal legal review chain for Sparkle Dish: Legal review reviewer Claims Counsel, Enterprise Legal → Chief Marketing Officer, Meridian\. Approve or reject\.$/);
  });

  it('Claims Counsel approves from the row, after the confirm, and only then does the chain change', async () => {
    const { change } = proposed(head, legalChain, { reviewerIds: [cmo.id, legalChain.reviewers[1].stakeholderId] });
    storeRows(CHAIN_CHANGE_COLLECTION, [change]);
    mountPage(ApprovalGovernancePage, '/approval-governance?tab=chains', signInAs(counsel));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Proposal legal review chain change for Sparkle Dish' }));
    const box = await screen.findByTestId('decision-confirm');
    expect(box).toHaveTextContent('Approve the change to the Proposal legal review chain for Sparkle Dish?');
    fireEvent.click(within(box).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(legalNow()).toBe(cmo.id));
    expect(storedRows<ChainChange>(CHAIN_CHANGE_COLLECTION)[0].status).toBe('Approved');
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith(`NTF-CHN-${change.id}-SET-`)).map((n) => n.recipientStakeholderId);
    expect(told.sort()).toEqual([counsel.id, cmo.id].sort());
  });

  it.each([
    ['Marketing Technology Admin', admin],
    ['Brand Manager, Beauty & Personal Care', beauty],
    ['Brand Manager, Home Care', homeCare],
  ])('as %s, Chains has no Edit', async (_label, who) => {
    mountPage(ApprovalGovernancePage, '/approval-governance?tab=chains', signInAs(who));
    await screen.findByText('Approval chains');
    /* They do see chains: read-only, not hidden. */
    expect(screen.getAllByText(/^(Claims|Proposal legal review)$/).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: /^Edit .* chain for / })).toHaveLength(0);
  });
});
