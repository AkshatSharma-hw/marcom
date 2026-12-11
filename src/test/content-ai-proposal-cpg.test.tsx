/**
 * CONT-002, at Meridian (the cpg pack). An AI draft is a proposal until a person accepts
 * it: V1 stays "Current", V1.1 reads "Proposed · Accept as current". Accept and Reject are
 * held to the content edit right and the In Review lock; who decided, and when, is kept on
 * the version and in the audit trail. Generate, Refine and Localize are offered to the
 * item's own people, and the owner is told when anyone else adds a version.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

import { TooltipProvider } from '@/components/ui/tooltip';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { versionOrigin } from '@/data/selectors/originSelectors';
import type { AppRole, AuditRecord, Content, ContentVersion, Notification } from '@/data/types';
import {
  AI_DRAFT_REFUSAL,
  acceptProposal,
  aiDraftBlock,
  currentVersionOf,
  proposalDecisionBlock,
  versionAddedNotice,
} from '@/lib/contentProposal';
import { CONTENT_EDIT_REFUSAL, IN_REVIEW_LOCK } from '@/lib/contentVersionSave';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ContentDetail from '@/pages/ContentDetail';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';
import { installPageStubs, storeRows, storedRows } from './sweep/orgMount';

const db = getPackDB('cpg');
const content = (id: string) => db.contents.find((c) => c.id === id) as Content;
/** CNT-025: Draft email owned by the Content Lead (STK-002), campaign CMP-016 (STK-007). */
const DRAFT = 'CNT-025';
/** CNT-024: In Review, owned by the Campaign Manager (STK-007). */
const IN_REVIEW = 'CNT-024';

function mountContent(id: string, role: AppRole) {
  localStorage.setItem('marcomm-role', role);
  return render(
    <MemoryRouter initialEntries={[`/content/${id}`]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path="/content/:id" element={<ContentDetail />} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

const rows = <T,>(collection: string, seed: readonly T[]): T[] =>
  storedRows<T>(collection).length ? storedRows<T>(collection) : [...seed];
const versionsOf = (id: string) => rows<ContentVersion>('contentVersions', db.contentVersions).filter((v) => v.contentId === id);
const contentNow = (id: string) => rows<Content>('contents', db.contents).find((c) => c.id === id) as Content;
const auditTrail = (): AuditRecord[] =>
  JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? 'null')?.audit ?? [];

/** The version-history row for a version number: the block holding its number label. */
function versionRow(versionNumber: string): HTMLElement {
  const label = screen.getAllByText(versionNumber, { selector: 'span.tabular-nums' })[0];
  return label.closest('div.flex')?.parentElement as HTMLElement;
}

function generateDraft() {
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: /Generate draft with AI/ }));
  });
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CONT-002: the rule', () => {
  it('offers the AI actions to the owner, the Content Lead, the assigned agency and the campaign owner only', () => {
    const item = content(DRAFT);
    const campaignOwner = db.campaigns.find((c) => c.id === item.campaignId)?.ownerStakeholderId;
    /* CAMP-007: the Silk Hair campaign belongs to Brand Manager, Beauty & Personal Care. */
    expect(campaignOwner).toBe('STK-G08');
    expect(aiDraftBlock('Content Manager', 'STK-002', item, campaignOwner, false)).toBeNull();
    expect(aiDraftBlock('Brand Manager', 'STK-G08', item, campaignOwner, false)).toBeNull();
    expect(aiDraftBlock('Campaign Manager', 'STK-007', item, campaignOwner, false)).toBe(AI_DRAFT_REFUSAL);
    expect(aiDraftBlock('Agency User', 'STK-010', content(IN_REVIEW), 'STK-007', true)).toBeNull();
    expect(aiDraftBlock('CMO', 'STK-001', item, campaignOwner, false)).toBe(AI_DRAFT_REFUSAL);
    expect(aiDraftBlock('Brand Manager', 'STK-006', item, campaignOwner, false)).toBe(AI_DRAFT_REFUSAL);
    expect(aiDraftBlock('Platform Admin', 'STK-011', item, campaignOwner, false)).toBe(CONTENT_EDIT_REFUSAL);
  });

  it('never makes a proposal current by default, and accepting records who and when', () => {
    const v1 = { id: 'V1', locale: 'en-IN' } as ContentVersion;
    const proposed = { id: 'V11', locale: 'en-IN', proposal: { state: 'Proposed', proposedByStakeholderId: 'STK-007' } } as ContentVersion;
    expect(currentVersionOf({ currentVersionId: undefined }, [proposed, v1])).toBe(v1);
    const decision = acceptProposal(proposed, v1, 'STK-002');
    expect(decision.version.proposal).toEqual({
      state: 'Accepted',
      proposedByStakeholderId: 'STK-007',
      decidedByStakeholderId: 'STK-002',
      decidedAt: DEMO_NOW_ISO,
    });
    expect(decision.content.currentVersionId).toBe('V11');
  });

  it('holds Accept and Reject to the content edit right and the In Review lock', () => {
    const proposed = { proposal: { state: 'Proposed', proposedByStakeholderId: 'STK-002' } } as ContentVersion;
    expect(proposalDecisionBlock('Field and Store Team', content(DRAFT), proposed)).toBe(CONTENT_EDIT_REFUSAL);
    expect(proposalDecisionBlock('Platform Admin', content(DRAFT), proposed)).toBe(CONTENT_EDIT_REFUSAL);
    expect(proposalDecisionBlock('Content Manager', content(IN_REVIEW), proposed)).toBe(IN_REVIEW_LOCK);
    expect(proposalDecisionBlock('Content Manager', content(DRAFT), proposed)).toBeNull();
  });

  it('tells the owner "<name> added V<n> to <item> on Oct 31, 2026", and never the actor', () => {
    const notice = versionAddedNotice(content(IN_REVIEW), 'V1.1', {
      id: 'STK-002',
      name: 'Content Lead, Enterprise Marketing',
    }) as Notification;
    expect(notice.recipientStakeholderId).toBe('STK-007');
    expect(notice.message).toBe(
      'Content Lead, Enterprise Marketing added V1.1 to December price-off shelf talker on Oct 31, 2026',
    );
    expect(versionAddedNotice(content(DRAFT), 'V1.1', { id: 'STK-002', name: 'Content Lead' })).toBeNull();
  });

  it('marks an accepted proposal as accepted and a rejected one as waiting on no one', () => {
    const live = {
      ...db,
      contentVersions: [
        ...db.contentVersions,
        { id: 'CV-A', contentId: DRAFT, versionNumber: 'V1.1', locale: 'en-IN', body: 'x', aiGenerated: true, provenance: { source: 'ai-draft' }, proposal: { state: 'Accepted', proposedByStakeholderId: 'STK-002' }, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO },
        { id: 'CV-R', contentId: DRAFT, versionNumber: 'V1.2', locale: 'en-IN', body: 'x', aiGenerated: true, provenance: { source: 'ai-draft' }, proposal: { state: 'Rejected', proposedByStakeholderId: 'STK-002' }, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO },
      ] as ContentVersion[],
    };
    expect(versionOrigin(live, 'CV-A').origin).toBe('agent-accepted');
    expect(versionOrigin(live, 'CV-R').origin).toBe('manual');
  });
});

describe('CONT-002: the page', () => {
  it('generate a draft: V1 stays "Current", V1.1 shows "Proposed · Accept as current"', () => {
    mountContent(DRAFT, 'Content Manager');
    generateDraft();
    const v11 = versionsOf(DRAFT).find((v) => v.versionNumber === 'V1.1') as ContentVersion;
    expect(v11.proposal).toEqual({ state: 'Proposed', proposedByStakeholderId: 'STK-002' });
    expect(contentNow(DRAFT).currentVersionId).toBe('CV-034');

    const v1Row = versionRow('V1');
    expect(within(v1Row).getByText('Current')).toBeTruthy();
    const proposedRow = versionRow('V1.1');
    expect(within(proposedRow).queryByText('Current')).toBeNull();
    expect(within(proposedRow).getByText('Proposed')).toBeTruthy();
    expect(within(proposedRow).getByRole('button', { name: 'Accept as current' })).toBeTruthy();
    expect(within(proposedRow).getByText('Proposed by AI assistant')).toBeTruthy();
    expect(within(proposedRow).getAllByText(/AI assistant draft/).length).toBeGreaterThan(0);
  });

  it('Accept as current moves the current version and records who and when', () => {
    mountContent(DRAFT, 'Content Manager');
    generateDraft();
    act(() => {
      fireEvent.click(within(versionRow('V1.1')).getByRole('button', { name: 'Accept as current' }));
    });
    const v11 = versionsOf(DRAFT).find((v) => v.versionNumber === 'V1.1') as ContentVersion;
    expect(contentNow(DRAFT).currentVersionId).toBe(v11.id);
    expect(v11.proposal).toMatchObject({ state: 'Accepted', decidedByStakeholderId: 'STK-002', decidedAt: DEMO_NOW_ISO });
    const row = versionRow('V1.1');
    expect(within(row).getByText('Current')).toBeTruthy();
    expect(within(row).getByTestId('proposal-decision').textContent).toBe(
      'Accepted by Content Lead, Enterprise Marketing · Oct 31, 2026',
    );
    expect(auditTrail().some((a) => a.entityType === 'ContentVersion' && a.entityId === v11.id && a.actorStakeholderId === 'STK-002')).toBe(true);
  });

  it('Reject needs a reason of 10+ characters, keeps V1 current and tells the proposer', () => {
    storeRows('notifications', db.notifications);
    localStorage.setItem('marcomm-user', 'STK-G08');
    mountContent(DRAFT, 'Brand Manager');
    generateDraft();
    /* The Brand Manager is the campaign owner, not the item owner, so the owner is told. */
    const added = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-version-added-'));
    expect(added.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      ['STK-002', 'Brand Manager, Beauty & Personal Care added V1.1 to Scalp-care concept test invitation on Oct 31, 2026'],
    ]);
    cleanup();
    localStorage.removeItem('marcomm-user');

    /* The owner rejects it. */
    mountContent(DRAFT, 'Content Manager');
    fireEvent.click(within(versionRow('V1.1')).getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByTestId('decision-confirm');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'too short' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Reject/ }));
    expect(versionsOf(DRAFT).find((v) => v.versionNumber === 'V1.1')?.proposal?.state).toBe('Proposed');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Drops the concept test date.' } });
    act(() => {
      fireEvent.click(within(dialog).getByRole('button', { name: /^Reject/ }));
    });
    const v11 = versionsOf(DRAFT).find((v) => v.versionNumber === 'V1.1') as ContentVersion;
    expect(v11.proposal).toMatchObject({ state: 'Rejected', decidedByStakeholderId: 'STK-002', reason: 'Drops the concept test date.' });
    expect(contentNow(DRAFT).currentVersionId).toBe('CV-034');
    expect(within(versionRow('V1.1')).getByTestId('proposal-decision').textContent).toBe(
      'Rejected by Content Lead, Enterprise Marketing · Oct 31, 2026: Drops the concept test date.',
    );
    const told = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-version-rejected-'));
    expect(told.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      ['STK-G08', 'Content Lead, Enterprise Marketing rejected V1.1 on Scalp-care concept test invitation: Drops the concept test date.'],
    ]);
  });

  it('on an In Review item the proposal is added but Accept is "Locked while in review"', () => {
    storeRows('notifications', db.notifications);
    mountContent(IN_REVIEW, 'Content Manager');
    generateDraft();
    expect(contentNow(IN_REVIEW).currentVersionId).toBe('CV-033');
    const accept = within(versionRow('V1.1')).getByRole('button', { name: 'Accept as current' }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(accept.closest('[title]')?.getAttribute('title')).toBe(IN_REVIEW_LOCK);
    fireEvent.click(accept);
    expect(contentNow(IN_REVIEW).currentVersionId).toBe('CV-033');
    /* The item belongs to the Campaign Manager, who is told. */
    const added = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-version-added-'));
    expect(added.map((n) => n.recipientStakeholderId)).toEqual(['STK-007']);
  });

  it('an editor the item does not belong to sees the AI actions disabled, saying who can run them', () => {
    holdEveryBrand('CMO');
    mountContent(DRAFT, 'CMO');
    for (const name of [/Generate draft with AI/, /Refine current version/, /Request localization/]) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(button.closest('[title]')?.getAttribute('title')).toBe(AI_DRAFT_REFUSAL);
    }
    const before = versionsOf(DRAFT).length;
    fireEvent.click(screen.getByRole('button', { name: /Generate draft with AI/ }));
    expect(versionsOf(DRAFT)).toHaveLength(before);
  });
});
