/**
 * GRD-007 and CONT-010 on Meridian. Withdrawing a claim needs a reason, lists everything
 * carrying it, reopens the briefs that make it mandatory (no Clear until another claim is
 * chosen), holds the content and sends carrying it until the copy changes, and tells
 * each owner.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  CLAIM_HOLDS_COLLECTION, WITHDRAW_ROLE_REFUSAL, activeContentHold, holdLabel, planClaimWithdrawal,
  type ClaimHold, type WithdrawalRecords,
} from '@/data/enterprise/claimWithdrawal';
import { BRIEF_COLLECTIONS, clearBlockers, closeBlockers, getCreativeSeed, type CreativeBrief } from '@/data/enterprise/creative';
import { getGuardrailsSeed, type ClaimRecord } from '@/data/enterprise/guardrails';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { Communication, Content, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ContentList from '@/pages/ContentList';
import CreativePage from '@/pages/CreativePage';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const claims = getBrandMarketSeed(PACK).claims as ClaimRecord[];
const claim = (id: string) => claims.find((c) => c.id === id) as ClaimRecord;
const briefs = getCreativeSeed(PACK).briefs;
const counsel = { id: 'STK-003', role: 'Legal/Compliance Reviewer' as const };
const REASON = 'The four-week breakage study was not repeated for the new formula.';
const LINE = 'CLM-007 was withdrawn by Claims Counsel on Oct 31, 2026. Repair routine email series (CNT-013) uses it and is held until the copy is changed.';

const records: WithdrawalRecords = {
  rules: getBrandMarketSeed(PACK).rules,
  briefs,
  contents: db.contents,
  communications: db.communications,
  executions: db.channelExecutions,
  assets: [...getChannelCreativeSeed(PACK).assets, ...getGuardrailsSeed(PACK).assetClaims],
  people: db.stakeholders,
};
const plan = (claimId: string, reason = REASON, actor: { id: string; role: Parameters<typeof planClaimWithdrawal>[1]['actor']['role'] } = counsel) =>
  planClaimWithdrawal(claim(claimId), { reason, actor, actorLabel: 'Claims Counsel', at: DEMO_NOW_ISO, records });

describe('GRD-007: what a withdrawal reaches', () => {
  it('runs on Meridian at its as-of date', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(DEMO_NOW_ISO.slice(0, 10)).toBe('2026-10-31');
  });

  it('refuses without a reason, and refuses anyone but Legal', () => {
    expect(plan('CLM-007', '  ')).toMatchObject({ ok: false, error: expect.stringMatching(/^Give a reason/) });
    expect(plan('CLM-007', REASON, { id: 'STK-006', role: 'Brand Manager' })).toEqual({ ok: false, error: WITHDRAW_ROLE_REFUSAL });
    expect(plan('CLM-009')).toMatchObject({ ok: false, error: 'CLM-009 is not in use, so there is nothing to withdraw.' });
  });

  it('lists BRF-005, CNT-013, the repair routine social and the assets for CLM-007', () => {
    const result = plan('CLM-007');
    if (result.ok === false) throw new Error(result.error);
    const { impact } = result;
    expect(impact.ruleIds).toEqual(['GRD-008']);
    expect(impact.briefs.map((b) => b.id)).toEqual(expect.arrayContaining(['BRF-005']));
    expect(impact.contents.map((c) => c.id)).toEqual(expect.arrayContaining(['CNT-012', 'CNT-013']));
    expect(impact.communications.map((c) => `${c.id} ${c.subject}`)).toEqual(expect.arrayContaining(['COM-012 Repair routine social', 'COM-013 Repair routine email series']));
    expect(impact.assetIds).toEqual(expect.arrayContaining(['AST-010', 'AST-011', 'AST-019']));
  });

  it('lists BRF-001, BRF-007 and BRF-008 for CLM-003 and reopens their review', () => {
    const result = plan('CLM-003');
    if (result.ok === false) throw new Error(result.error);
    expect(result.impact.briefs.map((b) => b.id)).toEqual(['BRF-001', 'BRF-007', 'BRF-008']);
    for (const { patch } of result.briefPatches) {
      expect(patch.claimReview).toMatchObject({ state: 'Claim withdrawn', reviewerStakeholderId: 'STK-003', note: `CLM-003 withdrawn: ${REASON}` });
    }
    const brf001 = briefs.find((b) => b.id === 'BRF-001') as CreativeBrief;
    expect(brf001.claimReview.state).toBe('Cleared');
    const after = { ...brf001, claimReview: result.briefPatches[0].patch.claimReview };
    const library = claims.map((c) => (c.id === 'CLM-003' ? { ...c, ...result.claimPatch } : c));
    expect(clearBlockers(after, library)).toEqual(['CLM-003 was withdrawn and cannot be selected.']);
    expect(closeBlockers(after, [])).toContain('Legal has not cleared the mandatory claims.');
  });

  it('holds the live copy, pauses its sends and keeps the reason on the claim', () => {
    const result = plan('CLM-007');
    if (result.ok === false) throw new Error(result.error);
    expect(result.claimPatch).toEqual({ status: 'Withdrawn', withdrawal: { at: DEMO_NOW_ISO, byStakeholderId: 'STK-003', reason: REASON } });
    expect(result.contentPatches).toEqual(expect.arrayContaining([
      { id: 'CNT-012', patch: { status: 'Rework', updatedAt: DEMO_NOW_ISO } },
      { id: 'CNT-013', patch: { status: 'Rework', updatedAt: DEMO_NOW_ISO } },
    ]));
    expect(result.communicationPatches).toEqual(expect.arrayContaining([
      { id: 'COM-012', patch: { status: 'Paused', updatedAt: DEMO_NOW_ISO } },
      { id: 'COM-013', patch: { status: 'Paused', updatedAt: DEMO_NOW_ISO } },
    ]));
    const hold = result.holds.find((h) => h.subjectId === 'CNT-013') as ClaimHold;
    expect(hold).toMatchObject({ claimId: 'CLM-007', heldVersionId: 'CV-019', previousStatus: 'Published', reason: REASON });
    expect(holdLabel(hold.claimId)).toBe('Held: claim withdrawn (CLM-007)');
  });

  it('tells the owner of CNT-013, the Content Lead, in the stated words', () => {
    const result = plan('CLM-007');
    if (result.ok === false) throw new Error(result.error);
    const toContentLead = result.notices.filter((n) => n.recipientStakeholderId === 'STK-002' && n.subjectId === 'CNT-013');
    expect(toContentLead).toHaveLength(1);
    expect(toContentLead[0].message).toBe(`${LINE} Reason: ${REASON}`);
    /* The social post's owner, the Campaign Manager, and the brief's owner are told too. */
    expect(result.notices.some((n) => n.recipientStakeholderId === 'STK-007' && n.subjectId === 'COM-012')).toBe(true);
    expect(result.notices.some((n) => n.subjectId === 'BRF-005')).toBe(true);
  });

  it('lifts a content hold once the copy changes', () => {
    const result = plan('CLM-007');
    if (result.ok === false) throw new Error(result.error);
    const content = db.contents.find((c) => c.id === 'CNT-013') as Content;
    expect(activeContentHold(result.holds, content)?.claimId).toBe('CLM-007');
    expect(activeContentHold(result.holds, { ...content, currentVersionId: 'CV-099' })).toBeUndefined();
  });
});

describe('GRD-007 and CONT-010 in the pages', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const withdraw = (claimId: string, reason: string) => {
    mountPage(GuardrailsPage, '/guardrails?tab=claims', 'Legal/Compliance Reviewer');
    fireEvent.click(screen.getByRole('button', { name: `Withdraw ${claimId}` }));
    const dialog = screen.getByTestId('decision-confirm');
    if (reason) fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: reason } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    return dialog;
  };
  const stored = <T,>(id: string) => storedRows<T>(id);
  const claimRow = (id: string) => stored<ClaimRecord>(BRAND_COLLECTIONS.claims).find((c) => c.id === id);

  it('lists BRF-005, CNT-013 and the repair routine social in the confirm, and needs a reason', () => {
    mountPage(GuardrailsPage, '/guardrails?tab=claims', 'Legal/Compliance Reviewer');
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw CLM-007' }));
    const dialog = screen.getByTestId('decision-confirm');
    expect(within(dialog).getByText('Withdraw CLM-007?')).toBeInTheDocument();
    const listed = within(dialog).getByTestId('withdraw-impact');
    expect(listed).toHaveTextContent('BRF-005 Silk Hair repair ritual, India');
    expect(listed).toHaveTextContent('CNT-013 Repair routine email series (Published)');
    expect(listed).toHaveTextContent('COM-012 Repair routine social (Live)');
    expect(listed).toHaveTextContent('GRD-008');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    expect(within(dialog).getByText(/^Give a reason/)).toBeInTheDocument();
    expect(claimRow('CLM-007')?.status ?? 'Approved').toBe('Approved');
  });

  it('holds CNT-013 in Content studio and rings its owner\'s bell after CLM-007 is withdrawn', () => {
    withdraw('CLM-007', REASON);
    expect(claimRow('CLM-007')).toMatchObject({ status: 'Withdrawn', withdrawal: { reason: REASON } });
    expect(stored<Content>('contents').find((c) => c.id === 'CNT-013')?.status).toBe('Rework');
    expect(stored<Communication>('communications').find((c) => c.id === 'COM-012')?.status).toBe('Paused');
    expect(stored<ClaimHold>(CLAIM_HOLDS_COLLECTION).map((h) => h.subjectId)).toEqual(expect.arrayContaining(['CNT-012', 'CNT-013', 'COM-012']));
    expect(stored<Notification>('notifications').some((n) => n.recipientStakeholderId === 'STK-002' && n.message.startsWith(LINE))).toBe(true);

    cleanup();
    mountPage(ContentList, '/content', 'Content Manager');
    const row = screen.getByRole('link', { name: 'Repair routine email series' }).closest('tr') as HTMLElement;
    expect(within(row).getByTestId('claim-hold')).toHaveTextContent('Held: claim withdrawn (CLM-007)');
    const social = screen.getByRole('link', { name: 'Repair routine social' }).closest('tr') as HTMLElement;
    expect(within(social).getByTestId('claim-hold')).toHaveTextContent('Held: claim withdrawn (CLM-007)');
  });

  it('shows BRF-001 as "Claim withdrawn, choose another" with no Clear after CLM-003 is withdrawn', () => {
    withdraw('CLM-003', 'The cold-water soak test was run on the old formula only.');
    expect(stored<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === 'BRF-001')?.claimReview.state).toBe('Claim withdrawn');

    cleanup();
    mountPage(CreativePage, '/creative?tab=claims', 'Legal/Compliance Reviewer');
    const rowOf = (id: string) => screen.getAllByTestId('creative-claims-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
    for (const id of ['BRF-001', 'BRF-007', 'BRF-008']) {
      expect(within(rowOf(id)).getByText('Claim withdrawn, choose another')).toBeInTheDocument();
      expect(within(rowOf(id)).queryByRole('button', { name: `Clear claims on ${id}` })).toBeNull();
    }
  });
});
